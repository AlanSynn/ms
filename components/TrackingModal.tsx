import React, { useState, useRef, useEffect, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { X, Upload, Crosshair, Play, Square, ArrowRight, Loader2, AlertCircle } from 'lucide-react';
import type { Point, ProjectState } from '../types';
import { createGifFrameSession, type GifFrameSession } from '../runtime/media/gifFrameSession';
import {
    fitTrackingMediaDimensions,
    assertTrackingVideoFile,
    assertTrackingVideoMetadata,
    TRACKING_GIF_MAX_COMPRESSED_BYTES,
    TRACKING_MANUAL_MAX_POINTS,
    TRACKING_MEDIA_MAX_FPS,
    type TrackingGifPlan,
} from '../runtime/media/trackingMediaPolicy';
import { smoothTrackingPoints, trackingPointsToWorldPath } from '../utils/trackingPath';
import { resolveRenderPerformancePolicy } from '../utils/renderPerformancePolicy';
import { useModalDialog } from '../hooks/useModalDialog';
import { ACTION_COLORS } from '../utils/sceneColors';
import { pressTargetRadius } from '../runtime/interactions/touchInput';

interface TrackingModalProps {
    isOpen: boolean;
    onClose: () => void;
    onTransfer: (path: Point[]) => void;
    performancePreset: ProjectState['settings']['performancePreset'];
}

interface VideoState {
    url: string;
    currentFrame: number;
    totalFrames: number;
    fps: number;
    width: number;
    height: number;
    isLoading: boolean;
    isGif: boolean;
}

const EMPTY_VIDEO_STATE: VideoState = {
    url: '',
    currentFrame: 0,
    totalFrames: 0,
    fps: TRACKING_MEDIA_MAX_FPS,
    width: 640,
    height: 480,
    isLoading: false,
    isGif: false,
};

export const TrackingModal: React.FC<TrackingModalProps> = ({ isOpen, onClose, onTransfer, performancePreset }) => {
    const mediaDetail = resolveRenderPerformancePolicy(performancePreset).interactiveDetail;
    const mediaLimits = {
        maxEdgePx: mediaDetail.maxMediaEdgePx,
        maxFrames: mediaDetail.maxMediaFrames,
        maxFramesPerSecond: mediaDetail.maxMediaFramesPerSecond,
    };
    // State
    const [videoState, setVideoState] = useState<VideoState>(EMPTY_VIDEO_STATE);

    const [isPlaying, setIsPlaying] = useState(false);
    const [error, setError] = useState<string | null>(null);

    // Manual correction state
    const [manualPoints, setManualPoints] = useState<{ x: number; y: number }[]>([]);  // Points placed in manual mode
    const [enableSmoothing, setEnableSmoothing] = useState(true);  // Smoothing checkbox - default ON
    const [connectEndPoints, setConnectEndPoints] = useState(true);  // Connect first/last points - default ON
    const [redrawKey, setRedrawKey] = useState(0);  // Used to force canvas redraw
    const [hoveredManualPoint, setHoveredManualPoint] = useState<number | null>(null);  // Index of point under mouse
    const [draggingManualPoint, setDraggingManualPoint] = useState<number | null>(null);  // Index of point being dragged
    const [isDraggingFile, setIsDraggingFile] = useState(false);  // For drag-drop file upload

    const canvasRef = useRef<HTMLCanvasElement>(null);
    const videoRef = useRef<HTMLVideoElement>(null);
    const fileInputRef = useRef<HTMLInputElement>(null);
    const dialogRef = useRef<HTMLDivElement>(null);
    const gifSessionRef = useRef<GifFrameSession | null>(null);
    const gifBitmapRef = useRef<ImageBitmap | null>(null);
    const gifPlanRef = useRef<TrackingGifPlan | null>(null);
    const mediaGenerationRef = useRef(0);
    const objectUrlRef = useRef('');
    const currentFrameRef = useRef(0);
    const timelineInputRef = useRef<HTMLInputElement>(null);
    const timelineLabelRef = useRef<HTMLSpanElement>(null);
    const timelineTimeRef = useRef<HTMLSpanElement>(null);
    const drawCanvasRef = useRef<() => void>(() => {});

    const updateTimeline = useCallback((frame: number, totalFrames: number, fps: number) => {
        const safeFrame = Math.max(0, Math.min(Math.max(0, totalFrames - 1), frame));
        currentFrameRef.current = safeFrame;
        if (timelineInputRef.current) timelineInputRef.current.value = String(safeFrame);
        if (timelineLabelRef.current) {
            timelineLabelRef.current.textContent = `Frame ${safeFrame + 1} / ${totalFrames}`;
        }
        if (timelineTimeRef.current) {
            timelineTimeRef.current.textContent = `${(safeFrame / Math.max(1, fps)).toFixed(2)}s`;
        }
    }, []);

    const releaseMedia = useCallback(() => {
        mediaGenerationRef.current += 1;
        setIsPlaying(false);
        videoRef.current?.pause();
        gifSessionRef.current?.close();
        gifSessionRef.current = null;
        gifBitmapRef.current?.close();
        gifBitmapRef.current = null;
        gifPlanRef.current = null;
        canvasRef.current?.removeAttribute('data-gif-delivered-frame');
        if (objectUrlRef.current) URL.revokeObjectURL(objectUrlRef.current);
        objectUrlRef.current = '';
        currentFrameRef.current = 0;
    }, []);

    useEffect(() => {
        if (isOpen) {
            setRedrawKey(prev => prev + 1);
        } else {
            releaseMedia();
            setVideoState(EMPTY_VIDEO_STATE);
            setError(null);
        }
    }, [isOpen, releaseMedia]);

    useEffect(() => () => releaseMedia(), [releaseMedia]);

    const handleFileSelect = async (event: React.ChangeEvent<HTMLInputElement>) => {
        const file = event.target.files?.[0];
        if (!file) return;

        releaseMedia();
        const generationId = ++mediaGenerationRef.current;
        const isGif = file.type === 'image/gif' || file.name.toLowerCase().endsWith('.gif');
        if (isGif) {
            if (file.size > TRACKING_GIF_MAX_COMPRESSED_BYTES) {
                setError('Failed to load media: GIF files must be 16MB or smaller.');
                if (fileInputRef.current) fileInputRef.current.value = '';
                return;
            }
        } else {
            try {
                assertTrackingVideoFile(file);
            } catch (error) {
                setError(`Failed to load media: ${error instanceof Error ? error.message : String(error)}`);
                if (fileInputRef.current) fileInputRef.current.value = '';
                return;
            }
        }
        const url = isGif ? `gif-worker:${generationId}` : URL.createObjectURL(file);
        if (!isGif) objectUrlRef.current = url;
        setVideoState(prev => ({
            ...prev,
            url,
            currentFrame: 0,
            isLoading: true,
            isGif,
        }));
        setError(null);
        setManualPoints([]);

        try {
            if (isGif) {
                let session: GifFrameSession;
                session = createGifFrameSession({
                    generationId,
                    file,
                    onReady: plan => {
                        if (generationId !== mediaGenerationRef.current) return;
                        gifPlanRef.current = plan;
                        const fps = Math.max(1, plan.fps);
                        setVideoState({
                            url,
                            currentFrame: 0,
                            totalFrames: plan.sampledFrames,
                            fps,
                            width: plan.width,
                            height: plan.height,
                            isLoading: true,
                            isGif: true
                        });
                        session.requestFrame(0);
                    },
                    onFrame: (frame, bitmap) => {
                        if (generationId !== mediaGenerationRef.current) {
                            bitmap.close();
                            return;
                        }
                        const activePlan = gifPlanRef.current;
                        if (!activePlan) {
                            bitmap.close();
                            return;
                        }
                        gifBitmapRef.current?.close();
                        gifBitmapRef.current = bitmap;
                        if (canvasRef.current) {
                            canvasRef.current.dataset.gifDeliveredFrame = String(frame);
                        }
                        drawCanvasRef.current();
                        updateTimeline(frame, activePlan.sampledFrames, activePlan.fps);
                        setVideoState(prev => prev.isLoading
                            ? { ...prev, isLoading: false }
                            : prev);
                    },
                    onError: message => {
                        if (generationId !== mediaGenerationRef.current) return;
                        releaseMedia();
                        setVideoState(EMPTY_VIDEO_STATE);
                        setError(`Failed to load media: ${message}`);
                    },
                    limits: mediaLimits,
                });
                gifSessionRef.current = session;
            } else {
                const video = document.createElement('video');
                try {
                    video.preload = 'metadata';
                    video.src = url;

                    await new Promise<void>((resolve, reject) => {
                        video.onloadedmetadata = () => resolve();
                        video.onerror = () => reject(new Error('Failed to load video'));
                    });

                    if (generationId !== mediaGenerationRef.current) return;
                    assertTrackingVideoMetadata({
                        width: video.videoWidth,
                        height: video.videoHeight,
                        durationSeconds: video.duration,
                    });
                    const duration = Math.max(1 / mediaLimits.maxFramesPerSecond, video.duration);
                    const totalFrames = Math.max(1, Math.min(
                        mediaLimits.maxFrames,
                        Math.ceil(duration * mediaLimits.maxFramesPerSecond),
                    ));
                    const fps = Math.max(1, Math.min(mediaLimits.maxFramesPerSecond, totalFrames / duration));
                    const dimensions = fitTrackingMediaDimensions(
                        video.videoWidth,
                        video.videoHeight,
                        mediaLimits.maxEdgePx,
                    );

                    setVideoState({
                        url,
                        currentFrame: 0,
                        totalFrames,
                        fps,
                        width: dimensions.width,
                        height: dimensions.height,
                        isLoading: false,
                        isGif: false
                    });
                    updateTimeline(0, totalFrames, fps);
                } finally {
                    video.removeAttribute('src');
                    video.load();
                    video.remove();
                }
            }
        } catch (err) {
            if (generationId !== mediaGenerationRef.current) return;
            releaseMedia();
            setVideoState(EMPTY_VIDEO_STATE);
            setError('Failed to load media: ' + (err instanceof Error ? err.message : 'Unknown error'));
        } finally {
            if (fileInputRef.current) fileInputRef.current.value = '';
        }
    };

    // Process a dropped or selected file
    const processDroppedFile = async (file: File) => {
        const validTypes = ['video/mp4', 'video/webm', 'image/gif'];
        const isValidExtension = file.name.toLowerCase().match(/\.(mp4|webm|gif)$/);

        if (!validTypes.includes(file.type) && !isValidExtension) {
            setError('Unsupported format. Please use MP4, WebM, or GIF.');
            return;
        }

        // Reuse the same file-selection path for drop and picker input.
        const syntheticEvent = {
            target: { files: [file] }
        } as unknown as React.ChangeEvent<HTMLInputElement>;

        await handleFileSelect(syntheticEvent);
    };

    // Drag and drop handlers
    const handleDragOver = (e: React.DragEvent) => {
        e.preventDefault();
        e.stopPropagation();
        setIsDraggingFile(true);
    };

    const handleDragLeave = (e: React.DragEvent) => {
        e.preventDefault();
        e.stopPropagation();
        setIsDraggingFile(false);
    };

    const handleDrop = async (e: React.DragEvent) => {
        e.preventDefault();
        e.stopPropagation();
        setIsDraggingFile(false);

        const files = e.dataTransfer.files;
        if (files.length > 0) {
            await processDroppedFile(files[0]);
        }
    };

    const seekToFrame = useCallback((frame: number) => {
        setIsPlaying(false);
        const targetFrame = Math.max(
            0,
            Math.min(Math.max(0, videoState.totalFrames - 1), frame),
        );
        if (videoState.isGif) {
            gifSessionRef.current?.requestFrame(targetFrame);
            if (timelineInputRef.current) {
                timelineInputRef.current.value = String(currentFrameRef.current);
            }
            return;
        }
        updateTimeline(targetFrame, videoState.totalFrames, videoState.fps);
        if (videoRef.current && !videoState.isGif) {
            const time = currentFrameRef.current / videoState.fps;
            videoRef.current.currentTime = time;
        }
    }, [updateTimeline, videoState.fps, videoState.isGif, videoState.totalFrames]);

    useEffect(() => {
        if (!isOpen || !isPlaying || videoState.totalFrames <= 1) return;
        let cancelled = false;
        let animationFrame = 0;
        let videoFrame = 0;

        if (videoState.isGif) {
            let nextFrameAt = performance.now();
            const tick = (time: number) => {
                if (cancelled) return;
                if (time >= nextFrameAt) {
                    const nextFrame = (currentFrameRef.current + 1) % videoState.totalFrames;
                    gifSessionRef.current?.requestFrame(nextFrame);
                    nextFrameAt = time + 1000 / videoState.fps;
                }
                animationFrame = requestAnimationFrame(tick);
            };
            animationFrame = requestAnimationFrame(tick);
        } else {
            const video = videoRef.current;
            if (!video) return;
            video.loop = true;
            const drawVideoFrame = (_time: number, metadata?: VideoFrameCallbackMetadata) => {
                if (cancelled) return;
                const mediaTime = metadata?.mediaTime ?? video.currentTime;
                const frame = Math.min(
                    videoState.totalFrames - 1,
                    Math.floor(mediaTime * videoState.fps),
                );
                if (frame !== currentFrameRef.current) {
                    updateTimeline(frame, videoState.totalFrames, videoState.fps);
                    drawCanvasRef.current();
                }
                if ('requestVideoFrameCallback' in video) {
                    videoFrame = video.requestVideoFrameCallback(drawVideoFrame);
                } else {
                    animationFrame = requestAnimationFrame((time) => drawVideoFrame(time));
                }
            };
            void video.play().catch(() => setIsPlaying(false));
            if ('requestVideoFrameCallback' in video) {
                videoFrame = video.requestVideoFrameCallback(drawVideoFrame);
            } else {
                animationFrame = requestAnimationFrame((time) => drawVideoFrame(time));
            }
        }

        return () => {
            cancelled = true;
            if (animationFrame) cancelAnimationFrame(animationFrame);
            const video = videoRef.current;
            if (videoFrame && video && 'cancelVideoFrameCallback' in video) {
                video.cancelVideoFrameCallback(videoFrame);
            }
            video?.pause();
        };
    }, [isOpen, isPlaying, updateTimeline, videoState.fps, videoState.isGif, videoState.totalFrames]);

    // Helper to convert a pointer position to canvas coordinates
    const getCanvasCoordinates = (event: Pick<React.PointerEvent<HTMLCanvasElement>, 'clientX' | 'clientY'>) => {
        const canvas = canvasRef.current;
        if (!canvas) return null;

        const rect = canvas.getBoundingClientRect();
        const canvasAspect = canvas.width / canvas.height;
        const containerAspect = rect.width / rect.height;

        let renderWidth, renderHeight, offsetX, offsetY;
        if (canvasAspect > containerAspect) {
            renderWidth = rect.width;
            renderHeight = rect.width / canvasAspect;
            offsetX = 0;
            offsetY = (rect.height - renderHeight) / 2;
        } else {
            renderHeight = rect.height;
            renderWidth = rect.height * canvasAspect;
            offsetX = (rect.width - renderWidth) / 2;
            offsetY = 0;
        }

        const clickX = event.clientX - rect.left - offsetX;
        const clickY = event.clientY - rect.top - offsetY;

        if (clickX < 0 || clickX > renderWidth || clickY < 0 || clickY > renderHeight) {
            return null;
        }

        return {
            x: (clickX / renderWidth) * canvas.width,
            y: (clickY / renderHeight) * canvas.height,
            /** Canvas pixels per screen pixel, so a finger target can be sized on screen. */
            scale: canvas.width / renderWidth,
        };
    };

    // Helper: Find if a point is at the given coordinates (within hit radius)
    const getManualPointAtPosition = (coords: { x: number; y: number; scale: number }, pointerType?: string): number | null => {
        const HIT_RADIUS = 15;  // Canvas pixels of tolerance for a mouse or pen; a finger gets 44 screen pixels
        const hitRadius = Math.max(HIT_RADIUS, pressTargetRadius(pointerType, 0) * coords.scale);
        for (let i = 0; i < manualPoints.length; i++) {
            const pt = manualPoints[i];
            const dist = Math.hypot(pt.x - coords.x, pt.y - coords.y);
            if (dist <= hitRadius) {
                return i;
            }
        }
        return null;
    };

    // Pointer DOWN - drag a point or add a new one with a mouse, pen, or finger
    const handleCanvasPointerDown = (event: React.PointerEvent<HTMLCanvasElement>) => {
        if (event.button !== 0 || !videoState.url) return; // Primary button, pen tip, or finger only
        if (!event.isPrimary) return; // A second finger or a resting palm adds nothing

        const coords = getCanvasCoordinates(event);
        if (!coords) return;

        // MANUAL MODE: Check if pressing an existing point to drag, or add new
        const pointIndex = getManualPointAtPosition(coords, event.pointerType);
        if (pointIndex !== null) {
            // Start dragging existing point; a pen or finger keeps it until lifted
            if (event.pointerType !== 'mouse') event.currentTarget.setPointerCapture(event.pointerId);
            setDraggingManualPoint(pointIndex);
        } else {
            if (manualPoints.length >= TRACKING_MANUAL_MAX_POINTS) {
                setError(`Trace points are limited to ${TRACKING_MANUAL_MAX_POINTS}.`);
                return;
            }
            // Add new point
            setManualPoints(prev => [...prev, coords]);
        }
    };

    // Pointer MOVE - drag a manual point or track hover
    const handleCanvasPointerMove = (event: React.PointerEvent<HTMLCanvasElement>) => {
        if (!event.isPrimary) return;
        const coords = getCanvasCoordinates(event);
        if (!coords) return;

        // Manual mode: Handle point dragging or hover detection
        if (draggingManualPoint !== null) {
            // Update dragged point position
            setManualPoints(prev => prev.map((pt, i) =>
                i === draggingManualPoint ? coords : pt
            ));
        } else {
            // Check for hover over points
            const pointIndex = getManualPointAtPosition(coords, event.pointerType);
            setHoveredManualPoint(pointIndex);
        }
    };

    // Pointer UP or CANCEL - stop dragging
    const handleCanvasPointerUp = (event: React.PointerEvent<HTMLCanvasElement>) => {
        if (!event.isPrimary) return;
        // Stop any manual point dragging
        if (draggingManualPoint !== null) {
            setDraggingManualPoint(null);
            return;
        }
    };

    // A mouse leaving the canvas ends its drag; a captured pen or finger keeps dragging
    const handleCanvasPointerLeave = (event: React.PointerEvent<HTMLCanvasElement>) => {
        if (event.pointerType === 'mouse') handleCanvasPointerUp(event);
    };

    // Handle canvas RIGHT click - delete single point in manual mode
    const handleCanvasRightClick = (event: React.MouseEvent<HTMLCanvasElement>) => {
        event.preventDefault();

        // MANUAL MODE: Delete only the clicked point (if any)
        const coords = getCanvasCoordinates(event);
        if (coords) {
            const pointIndex = getManualPointAtPosition(coords);
            if (pointIndex !== null) {
                // Remove only this point
                setManualPoints(prev => prev.filter((_, i) => i !== pointIndex));
                return;
            }
        }
    };

    const drawCanvas = useCallback(() => {
        const canvas = canvasRef.current;
        const video = videoRef.current;
        if (!canvas || !videoState.url) return;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        if (videoState.isGif) {
            if (gifBitmapRef.current) {
                ctx.drawImage(gifBitmapRef.current, 0, 0, canvas.width, canvas.height);
            }
        } else if (video?.readyState && video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA) {
            ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
        }

        if (manualPoints.length === 0) return;
        const scaleX = canvas.width / videoState.width;
        const scaleY = canvas.height / videoState.height;
        const displayPoints = smoothTrackingPoints(manualPoints, {
            enabled: enableSmoothing,
            connectEndPoints
        });
        if (displayPoints.length > 1) {
            ctx.beginPath();
            ctx.moveTo(displayPoints[0].x * scaleX, displayPoints[0].y * scaleY);
            for (let i = 1; i < displayPoints.length; i++) {
                ctx.lineTo(displayPoints[i].x * scaleX, displayPoints[i].y * scaleY);
            }
            if (connectEndPoints) {
                ctx.lineTo(displayPoints[0].x * scaleX, displayPoints[0].y * scaleY);
            }
            ctx.strokeStyle = enableSmoothing ? 'rgba(124, 58, 237, 0.95)' : 'rgba(124, 58, 237, 0.7)';
            ctx.lineWidth = 3;
            ctx.setLineDash([]);
            ctx.stroke();
        }
        manualPoints.forEach((pt, idx) => {
            const isHovered = hoveredManualPoint === idx;
            const isDragging = draggingManualPoint === idx;
            const radius = (isHovered || isDragging) ? 12 : 8;
            ctx.beginPath();
            ctx.arc(pt.x * scaleX, pt.y * scaleY, radius, 0, Math.PI * 2);
            ctx.fillStyle = isDragging
                ? ACTION_COLORS.press
                : isHovered
                    ? ACTION_COLORS.hover
                    : ACTION_COLORS.base;
            ctx.fill();
            ctx.strokeStyle = '#fff';
            ctx.lineWidth = 2;
            ctx.stroke();
            ctx.fillStyle = '#fff';
            ctx.font = "bold 10px 'Atkinson Hyperlegible Next', sans-serif";
            ctx.textAlign = 'center';
            ctx.fillText(`${idx + 1}`, pt.x * scaleX, pt.y * scaleY + 3);
        });
    }, [connectEndPoints, draggingManualPoint, enableSmoothing, hoveredManualPoint, manualPoints, videoState.height, videoState.isGif, videoState.url, videoState.width]);
    drawCanvasRef.current = drawCanvas;

    useEffect(() => {
        if (isOpen) drawCanvas();
    }, [drawCanvas, isOpen, redrawKey]);



    // Transfer path to main canvas - normalized and centered
    const handleTransfer = () => {
        if (manualPoints.length < 2) return;
        const points: Point[] = trackingPointsToWorldPath(manualPoints, {
            enabled: enableSmoothing,
            connectEndPoints
        });
        onTransfer(points);
        releaseMedia();
        onClose();
    };

    const closeModal = () => {
        releaseMedia();
        onClose();
    };
    useModalDialog(isOpen, dialogRef, closeModal);

    if (!isOpen) return null;

    const modal = (
        <div className="trace-backdrop" style={{ zIndex: 1000 }}>
            <div
                ref={dialogRef}
                className="trace-dialog"
                role="dialog"
                aria-modal="true"
                tabIndex={-1}
                aria-labelledby="trace-dialog-title"
                data-testid="tracking-modal"
                data-media-policy={`max-${mediaLimits.maxEdgePx}px-${mediaLimits.maxFramesPerSecond}fps-${mediaLimits.maxFrames}-samples-one-bitmap`}
            >
                <div className="trace-head">
                    <div className="trace-title">
                        <Crosshair size={20} aria-hidden="true" />
                        <h2 id="trace-dialog-title">Trace</h2>
                    </div>
                    <button type="button" onClick={closeModal} className="btn-secondary trace-icon-button" aria-label="Close trace">
                        <X size={18} aria-hidden="true" />
                    </button>
                </div>

                <div className="trace-body">
                    <div
                        className="trace-stage"
                        onDragOver={handleDragOver}
                        onDragLeave={handleDragLeave}
                        onDrop={handleDrop}
                    >
                        {!videoState.url ? (
                            <div
                                className={`trace-drop ${isDraggingFile ? 'is-dragging' : ''}`}
                                onClick={() => fileInputRef.current?.click()}
                            >
                                <Upload size={40} aria-hidden="true" />
                                <p className="trace-drop-title">
                                    {isDraggingFile ? 'Drop' : 'Drop media'}
                                </p>
                                <p className="trace-drop-action">Browse</p>
                                <p className="trace-drop-hint">MP4 · WebM · GIF</p>
                            </div>
                        ) : (
                            <>
                                {/* Hidden video element for video files */}
                                {!videoState.isGif && (
                                    <video
                                        ref={videoRef}
                                        src={videoState.url}
                                        className="hidden"
                                        preload="metadata"
                                        onLoadedData={() => {
                                            if (videoRef.current) {
                                                videoRef.current.currentTime = 0;
                                                drawCanvasRef.current();
                                            }
                                        }}
                                        onSeeked={() => drawCanvasRef.current()}
                                    />
                                )}
                                <canvas
                                    ref={canvasRef}
                                    width={videoState.width}
                                    height={videoState.height}
                                    onPointerDown={handleCanvasPointerDown}
                                    onPointerMove={handleCanvasPointerMove}
                                    onPointerUp={handleCanvasPointerUp}
                                    onPointerCancel={handleCanvasPointerUp}
                                    onPointerLeave={handleCanvasPointerLeave}
                                    onContextMenu={handleCanvasRightClick}
                                    className="trace-canvas"
                                />
                            </>
                        )}

                        {videoState.isLoading && (
                            <div className="trace-loading" role="status" aria-label="Loading media">
                                <Loader2 size={32} className="animate-spin" aria-hidden="true" />
                            </div>
                        )}
                    </div>

                    {/* Timeline: the frame label must stay the first span beside the range input. */}
                    {videoState.url && !videoState.isLoading && (
                        <div className="trace-timeline">
                            <button
                                type="button"
                                onClick={() => setIsPlaying(!isPlaying)}
                                className="btn-secondary trace-icon-button"
                                title={isPlaying ? 'Stop' : 'Play'}
                                aria-label={isPlaying ? 'Stop' : 'Play'}
                            >
                                {isPlaying ? <Square size={16} aria-hidden="true" /> : <Play size={16} aria-hidden="true" />}
                            </button>

                            <span ref={timelineLabelRef} className="trace-frame">
                                Frame {videoState.currentFrame + 1} / {videoState.totalFrames}
                            </span>
                            <input
                                ref={timelineInputRef}
                                key={videoState.url}
                                type="range"
                                min={0}
                                max={Math.max(0, videoState.totalFrames - 1)}
                                defaultValue={videoState.currentFrame}
                                onChange={(e) => {
                                    seekToFrame(parseInt(e.target.value));
                                }}
                                className="trace-range"
                                aria-label="Trace frame"
                            />
                            <span ref={timelineTimeRef} className="trace-time">
                                {(videoState.currentFrame / videoState.fps).toFixed(2)}s
                            </span>
                        </div>
                    )}

                    {error && (
                        <div className="error trace-error" role="alert">
                            <AlertCircle size={16} aria-hidden="true" />
                            {error}
                        </div>
                    )}
                </div>

                <div className="trace-foot">
                    <div className="trace-foot-group">
                        <input
                            ref={fileInputRef}
                            type="file"
                            accept="video/mp4,video/webm,image/gif"
                            onChange={handleFileSelect}
                            className="hidden"
                        />
                        <button
                            type="button"
                            onClick={() => fileInputRef.current?.click()}
                            className="btn-secondary"
                            data-autofocus
                        >
                            <Upload size={16} aria-hidden="true" />
                            Load Media
                        </button>
                        {manualPoints.length > 0 && (
                            <span className="trace-ready">Path ready</span>
                        )}
                    </div>

                    <div className="trace-foot-group">
                        <label className="trace-check">
                            <input
                                type="checkbox"
                                checked={enableSmoothing}
                                onChange={(e) => setEnableSmoothing(e.target.checked)}
                            />
                            <span>Smooth</span>
                        </label>
                        <label className="trace-check">
                            <input
                                type="checkbox"
                                checked={connectEndPoints}
                                onChange={(e) => setConnectEndPoints(e.target.checked)}
                            />
                            <span>Close loop</span>
                        </label>
                        <button
                            type="button"
                            onClick={handleTransfer}
                            disabled={manualPoints.length < 2}
                            className="btn-primary"
                        >
                            <ArrowRight size={16} aria-hidden="true" />
                            Use path
                        </button>
                    </div>
                </div>
            </div>
        </div>
    );

    return typeof document === 'undefined' ? modal : createPortal(modal, document.body);
};
