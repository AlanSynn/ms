import React, { startTransition, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ArrowRight, FileJson, FolderOpen, PersonStanding } from 'lucide-react';
import type { BrowserRecoveryCandidate } from '../../hooks/useColdAutosaveRecovery';
import { BrowserRecoveryAction } from './BrowserRecoveryAction';
import { ClassSlot } from '../classSpace/ClassSpaceSlot';
import type { BodyPartLayer, MechanismConfig, Point, ProjectState } from '../../types';
import { pathFromPoints, sceneToSvg } from '../../utils/coordinates';
import { gearTrainCenters, gearTrainPitchRadii } from '../../utils/kinematics';
import { unpaintedStarter } from '../../utils/artworkTargets';
import { type ClassroomLessonId, createLessonProject, createSampleProject } from '../../utils/project';
import { fabricablePartOutlinePoints, partLandmarkLocalPoints, partOutlinePathD } from '../../utils/partGeometry';
import { ACTION_COLORS, HINGE_COLORS, PATH_COLORS, SCENE_BACKGROUND } from '../../utils/sceneColors';

export type GuidedLessonTile = {
    id: string;
    label: string;
    outcome: string;
    changeCue: string;
    buildCue: string;
    actionLabel: string;
    sensemaking?: {
        directTranslation?: string;
        tryThis?: string;
        expectedAnswer?: string;
        evidenceCue?: string;
        clipSlot?: 'generated-loop' | 'local-asset' | 'optional-url';
    };
};


const sceneDistance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);

const transformPartLocalToScene = (part: BodyPartLayer, point: Point): Point => {
    const angle = (part.transform.rotation * Math.PI) / 180;
    const scale = part.transform.scale || 1;
    const x = point.x * scale;
    const y = point.y * scale;
    return {
        x: part.transform.x + x * Math.cos(angle) - y * Math.sin(angle),
        y: part.transform.y + x * Math.sin(angle) + y * Math.cos(angle)
    };
};

const previewViewBox = (points: Point[]) => {
    const fallback = { x: 210, y: 80, width: 480, height: 520 };
    if (!points.length) return fallback;
    const xs = points.map(point => point.x);
    const ys = points.map(point => point.y);
    const minX = Math.min(...xs);
    const maxX = Math.max(...xs);
    const minY = Math.min(...ys);
    const maxY = Math.max(...ys);
    const width = Math.max(180, maxX - minX);
    const height = Math.max(180, maxY - minY);
    const pad = Math.max(34, Math.min(82, Math.max(width, height) * 0.12));
    return {
        x: minX - pad,
        y: minY - pad,
        width: width + pad * 2,
        height: height + pad * 2
    };
};


const mechanismSceneAnchor = (mechanism: MechanismConfig): Point =>
    mechanism.sceneAnchor ?? mechanism.transform ?? { x: mechanism.anchorX ?? 0, y: mechanism.anchorY ?? 0 };

const lessonGearGlyphs = (project: ProjectState | null) => (project?.mechanisms ?? [])
    .filter(mechanism => mechanism.type === 'gear' || mechanism.type === 'planetary_gear')
    .map(mechanism => {
        const centers = mechanism.type === 'gear' ? gearTrainCenters(mechanism) : [mechanismSceneAnchor(mechanism)];
        const radii = mechanism.type === 'gear' ? gearTrainPitchRadii(mechanism) : (mechanism.gearTrainRadii ?? [38, mechanism.outputGearRadius ?? 38]);
        const r1 = Math.max(24, Math.min(62, radii[0] ?? 38));
        const r2 = Math.max(24, Math.min(62, radii[1] ?? r1));
        const c1 = sceneToSvg(centers[0] ?? mechanismSceneAnchor(mechanism));
        const c2 = sceneToSvg(centers.at(-1) ?? { x: (centers[0]?.x ?? 0) + r1 + r2 + 8, y: centers[0]?.y ?? 0 });
        return {
            id: mechanism.id,
            color: mechanism.color || '#7c3aed',
            c1,
            c2,
            r1,
            r2
        };
    });

const lessonPreviewProject = (lessonId: string): ProjectState | null => {
    try {
        return createLessonProject(lessonId as ClassroomLessonId);
    } catch {
        return null;
    }
};

const starterRigPreviewProject = (project: ProjectState): ProjectState => {
    return {
        ...project,
        paths: {},
        mechanisms: [],
        selectedPartId: undefined,
        selectedPathId: undefined,
        selectedMechanismId: undefined
    };
};

const GuidedLessonMotionPreview = ({ lessonId, project }: { lessonId: string; project: ProjectState | null }) => {
    const allVisibleParts = project?.partOrder
        .map(id => project.parts[id])
        .filter((part): part is BodyPartLayer => Boolean(part) && part.visible !== false) ?? [];
    const selectedPath = project?.selectedPathId ? project.paths[project.selectedPathId] : Object.values(project?.paths ?? {})[0];
    const generatedPath = !selectedPath ? project?.mechanisms.find(mechanism => mechanism.generatedPath?.length)?.generatedPath : undefined;
    const tracePoints = selectedPath?.points?.length ? selectedPath.points : generatedPath;
    const svgPoints: Point[] = [];
    const focusPoints: Point[] = [];
    const highlightedPartIds = new Set(
        [selectedPath?.partId, project?.selectedPartId]
            .filter((id): id is string => Boolean(id))
    );
    const previewPartIds = new Set(highlightedPartIds);
    const preferredPreviewParts = [
        'torso',
        'head',
        'left_arm_upper',
        'right_arm_upper',
        'left_leg_upper',
        'right_leg_upper'
    ];
    for (const id of preferredPreviewParts) {
        if (allVisibleParts.some(part => part.id === id)) previewPartIds.add(id);
    }
    for (const part of allVisibleParts) {
        if (previewPartIds.size >= 8) break;
        previewPartIds.add(part.id);
    }
    const visibleParts = allVisibleParts.filter(part => previewPartIds.has(part.id));
    const parts = visibleParts.map(part => {
        const landmarks = partLandmarkLocalPoints(part, project?.skeleton);
        const outline = fabricablePartOutlinePoints(part, landmarks);
        const outlineSvgPoints = outline.map(point => sceneToSvg(transformPartLocalToScene(part, point)));
        svgPoints.push(...outlineSvgPoints);
        if (highlightedPartIds.has(part.id)) focusPoints.push(...outlineSvgPoints);
        return { part, landmarks, outlineD: partOutlinePathD(part, landmarks, { scale: part.transform.scale, flipY: true }) };
    });
    const traceSvgPoints = tracePoints?.map(sceneToSvg) ?? [];
    svgPoints.push(...traceSvgPoints);
    focusPoints.push(...traceSvgPoints);
    const gearGlyphs = lessonGearGlyphs(project);
    for (const glyph of gearGlyphs) {
        const gearPoints = [
            { x: glyph.c1.x - glyph.r1, y: glyph.c1.y - glyph.r1 },
            { x: glyph.c1.x + glyph.r1, y: glyph.c1.y + glyph.r1 },
            { x: glyph.c2.x - glyph.r2, y: glyph.c2.y - glyph.r2 },
            { x: glyph.c2.x + glyph.r2, y: glyph.c2.y + glyph.r2 }
        ];
        svgPoints.push(...gearPoints);
        focusPoints.push(...gearPoints);
    }
    const box = previewViewBox(focusPoints.length >= 2 ? focusPoints : svgPoints);
    const traceD = tracePoints?.length ? pathFromPoints(tracePoints, Boolean(selectedPath?.closed), selectedPath?.smoothness ?? 42) : '';
    const traceLength = tracePoints?.slice(1).reduce((sum, point, index) => sum + sceneDistance(tracePoints[index] ?? point, point), 0) ?? 0;

    return <span className="guided-project-preview" data-testid={`guided-project-preview-${lessonId}`} data-preview-mode="rendered-character-motion" aria-hidden="true">
        <svg viewBox={`${box.x} ${box.y} ${box.width} ${box.height}`} role="img" focusable="false" data-motion-preview="character-path">
            {/* Flat scene fill, no gradient or drop shadow (DESIGN.md: flat surfaces). */}
            <rect x={box.x} y={box.y} width={box.width} height={box.height} rx="30" fill={SCENE_BACKGROUND} />
            <g>
                {parts.map(({ part, landmarks, outlineD }) => {
                    const origin = sceneToSvg(part.transform);
                    const highlighted = highlightedPartIds.has(part.id);
                    return <g key={part.id} transform={`translate(${origin.x} ${origin.y}) rotate(${-part.transform.rotation})`} opacity={highlighted ? 0.98 : 0.58}>
                        <path d={outlineD} fill={part.fillColor} stroke={highlighted ? ACTION_COLORS.base : '#475569'} strokeWidth={highlighted ? 3.6 : 1.35} />
                        {highlighted && landmarks.slice(0, 3).map((point, index) => <circle key={`${part.id}-pin-${index}`} cx={point.x * part.transform.scale} cy={-point.y * part.transform.scale} r={5.2} fill={HINGE_COLORS.core} stroke={HINGE_COLORS.ring} strokeWidth="2" />)}
                    </g>;
                })}
            </g>
            {gearGlyphs.map(glyph => <g key={glyph.id} opacity="0.92">
                <circle cx={glyph.c1.x} cy={glyph.c1.y} r={glyph.r1} fill="#e9f2ff" stroke={glyph.color} strokeWidth="5" strokeDasharray="4 6" />
                <circle cx={glyph.c2.x} cy={glyph.c2.y} r={glyph.r2} fill="#fceedb" stroke="#b76b1c" strokeWidth="5" strokeDasharray="4 6" />
                <path d={`M ${glyph.c1.x - glyph.r1 * 0.48} ${glyph.c1.y} A ${glyph.r1 * 0.48} ${glyph.r1 * 0.48} 0 1 0 ${glyph.c1.x + glyph.r1 * 0.48} ${glyph.c1.y}`} fill="none" stroke="#475569" strokeWidth="3" strokeLinecap="round" />
                <path d={`M ${glyph.c2.x + glyph.r2 * 0.48} ${glyph.c2.y} A ${glyph.r2 * 0.48} ${glyph.r2 * 0.48} 0 1 1 ${glyph.c2.x - glyph.r2 * 0.48} ${glyph.c2.y}`} fill="none" stroke="#475569" strokeWidth="3" strokeLinecap="round" />
            </g>)}
            {/* Cased like every student path (DESIGN.md, Paths): ink edge, white band, violet core. */}
            {traceD && <g>
                <path d={traceD} fill="none" stroke={PATH_COLORS.edge} strokeWidth="10.6" strokeLinecap="round" strokeLinejoin="round" />
                <path d={traceD} fill="none" stroke={PATH_COLORS.casing} strokeWidth="7.4" strokeLinecap="round" strokeLinejoin="round" />
                <path d={traceD} fill="none" stroke={PATH_COLORS.core} strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round" strokeDasharray={traceLength > 60 ? '10 9' : undefined} />
                {tracePoints && <circle cx={sceneToSvg(tracePoints[0]).x} cy={sceneToSvg(tracePoints[0]).y} r="6" fill={PATH_COLORS.core} />}
            </g>}
        </svg>
    </span>;
};

export const GettingStartedDialog = ({ guidedLessons, startsWithGuides = false, linkedLesson, hideForSession, onLesson, onSample, onPackage, onOpenProject, recoveryCandidate, onRecover, status, onHideForSessionChange, onClose }: {
    guidedLessons: readonly GuidedLessonTile[];
    /** Shows its second page first, for scripts/first-screen.tsx. */
    startsWithGuides?: boolean;
    /** The guide a link names, offered beside the browser backup that kept it from opening by itself. */
    linkedLesson?: GuidedLessonTile;
    hideForSession: boolean;
    onLesson: (lessonId: string, preparedProject?: ProjectState) => void;
    onSample: (preparedProject?: ProjectState) => void;
    onPackage: (files: File[]) => void;
    onOpenProject: () => void;
    recoveryCandidate?: BrowserRecoveryCandidate;
    onRecover: () => void;
    status?: string;
    onHideForSessionChange: (hidden: boolean) => void;
    onClose: () => void;
}) => {
    const dialogRef = useRef<HTMLElement>(null);
    const returnFocus = useRef(typeof document === 'undefined' ? null : document.activeElement);
    const packageInputRef = useRef<HTMLInputElement>(null);
    const [showGuided, setShowGuided] = useState(startsWithGuides);
    const [previewProjects, setPreviewProjects] = useState<Record<string, ProjectState | null>>({});
    const starterRigProject = useMemo(() => unpaintedStarter(createSampleProject()), []);
    const starterRigPreview = useMemo(
        () => starterRigPreviewProject(starterRigProject),
        [starterRigProject]
    );
    useLayoutEffect(() => { dialogRef.current?.focus(); }, [showGuided]);
    useEffect(() => () => {
        queueMicrotask(() => {
            const previous = returnFocus.current;
            if (previous instanceof HTMLElement && previous !== document.body && previous.isConnected) previous.focus();
            else document.querySelector<HTMLElement>('[data-testid="workflow-stage-project"]')?.focus();
        });
    }, []);
    useEffect(() => {
        if (!showGuided) return;
        let cancelled = false;
        let index = 0;
        let idleHandle = 0;
        let timeoutHandle = 0;
        const host = window as typeof window & {
            requestIdleCallback?: (callback: () => void, options?: { timeout: number }) => number;
            cancelIdleCallback?: (handle: number) => void;
        };
        const buildNext = () => {
            if (cancelled || index >= guidedLessons.length) return;
            const lesson = guidedLessons[index++];
            const prepared = lessonPreviewProject(lesson.id);
            startTransition(() => setPreviewProjects(current => ({
                ...current,
                [lesson.id]: prepared
            })));
            scheduleNext();
        };
        const scheduleNext = () => {
            if (cancelled || index >= guidedLessons.length) return;
            if (host.requestIdleCallback) {
                idleHandle = host.requestIdleCallback(buildNext, { timeout: 1_500 });
            } else {
                timeoutHandle = window.setTimeout(buildNext, 160);
            }
        };
        timeoutHandle = window.setTimeout(scheduleNext, 250);
        return () => {
            cancelled = true;
            if (idleHandle) host.cancelIdleCallback?.(idleHandle);
            if (timeoutHandle) window.clearTimeout(timeoutHandle);
        };
    }, [guidedLessons, showGuided]);
    const trapDialogFocus = (event: React.KeyboardEvent) => {
        if (event.key === 'Escape') {
            event.preventDefault();
            onClose();
            return;
        }
        if (event.key !== 'Tab') return;
        const dialog = dialogRef.current;
        if (!dialog) return;
        const focusables = Array.from(dialog.querySelectorAll('button:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])')).filter((element): element is HTMLElement => element instanceof HTMLElement && element.offsetParent !== null);
        if (!focusables.length) return;
        const first = focusables[0];
        const last = focusables.at(-1)!;
        const active = document.activeElement;
        if (!dialog.contains(active)) {
            event.preventDefault();
            first.focus();
        } else if (event.shiftKey && (active === first || active === dialog)) {
            event.preventDefault();
            last.focus();
        } else if (!event.shiftKey && active === last) {
            event.preventDefault();
            first.focus();
        }
    };

    return <div className="modal-backdrop starter-backdrop" role="presentation">
        <section ref={dialogRef} className="modal-sheet getting-started-dialog animate-rise" role="dialog" aria-modal="true" aria-labelledby="getting-started-title" data-testid="getting-started-dialog" tabIndex={-1} onKeyDown={trapDialogFocus}>
            <div className="getting-started-head">
                <h2 id="getting-started-title">{showGuided ? 'Pick a project.' : 'Start.'}</h2>
                <button type="button" className="btn-secondary" data-testid="getting-started-close" onClick={showGuided ? () => setShowGuided(false) : onClose}>{showGuided ? 'Starters' : 'Close'}</button>
            </div>
            {showGuided ? <div className="guided-project-library" data-testid="guided-project-library">
                {guidedLessons.map(lesson => <button key={lesson.id} type="button" className="template-tile primary guided-project-card" data-testid={`guided-project-card-${lesson.id}`} aria-label={`${lesson.actionLabel}: ${lesson.outcome}`} data-change-cue={lesson.changeCue} data-build-cue={lesson.buildCue} data-direct-translation={lesson.sensemaking?.directTranslation ?? ''} data-evidence-cue={lesson.sensemaking?.evidenceCue ?? ''} data-expected-answer={lesson.sensemaking?.expectedAnswer ?? ''} data-clip-slot={lesson.sensemaking?.clipSlot ?? ''} onClick={() => onLesson(lesson.id, previewProjects[lesson.id] ?? undefined)}>
                    <GuidedLessonMotionPreview lessonId={lesson.id} project={previewProjects[lesson.id]} />
                    <strong>{lesson.outcome}</strong>
                    <span className="guided-card-cues" aria-hidden="true">
                        <span><em>Change</em> {lesson.changeCue}</span>
                        <span><em>Build</em> {lesson.buildCue}</span>
                    </span>
                    <b>Open <ArrowRight size={16} aria-hidden="true"/></b>
                </button>)}
            </div> : <>
                {linkedLesson && <div className="getting-started-linked" data-testid="getting-started-linked-lesson">
                    <button type="button" className="btn-secondary browser-recovery-action" data-testid="getting-started-start-lesson" onClick={() => onLesson(linkedLesson.id)}>
                        <ArrowRight size={16} aria-hidden="true" />
                        <span><strong>Start {linkedLesson.label}</strong><small>{linkedLesson.outcome}</small></span>
                    </button>
                    {recoveryCandidate && <BrowserRecoveryAction candidate={recoveryCandidate} onRecover={onRecover} />}
                </div>}
                <div className="template-gallery" data-testid="getting-started-gallery">
                    <button type="button" className="template-tile primary" data-testid="getting-started-card-guided" aria-label="Open Guide" onClick={() => setShowGuided(true)}>
                        <span className="template-icon-slot guide-preview-slot" data-testid="getting-started-guide-preview">
                            <GuidedLessonMotionPreview lessonId="starter-rig" project={starterRigPreview} />
                        </span>
                        <strong>Guide</strong>
                        <b>Open <ArrowRight size={16} aria-hidden="true"/></b>
                    </button>
                    <button type="button" className="template-tile primary" data-testid="getting-started-card-humanoid" aria-label="Open starter rig" onClick={() => onSample(starterRigProject)}>
                        <span className="template-icon-slot"><PersonStanding size={18} aria-hidden="true"/></span>
                        <strong>Starter rig</strong>
                        <b>Start <ArrowRight size={16} aria-hidden="true"/></b>
                    </button>
                </div>
                <button type="button" className="getting-started-open-project"
                    data-testid="getting-started-open-project" aria-label="Open Project" onClick={onOpenProject}>
                    <FolderOpen size={28} aria-hidden="true" />
                    <span><strong>Open Project</strong><small>Open a project file you saved.</small></span>
                    <span className="open-project-choose" aria-hidden="true">Choose file</span>
                </button>
                {status && <div className="text-sm" role="status" data-testid="entry-file-status" data-capture-mask>{status}</div>}
                <div className="getting-started-foot">
                    <div className="getting-started-file-actions" data-testid="getting-started-file-actions">
                        <button type="button" className="btn-secondary cursor-pointer" data-testid="getting-started-open-character" onClick={() => packageInputRef.current?.click()}><FileJson size={16}/> Character file</button>
                        <input ref={packageInputRef} data-testid="getting-started-package-input" hidden type="file" multiple accept=".json,.yaml,.yml,image/png,image/jpeg,image/webp,image/svg+xml" onChange={e => {
                            const files = e.currentTarget.files ? Array.from(e.currentTarget.files) : [];
                            e.currentTarget.value = '';
                            if (files.length) onPackage(files);
                        }}/>
                        {__MOTIONCRAFT_CLASS_SPACE__ && <ClassSlot name="entry" />}
                        {recoveryCandidate && !linkedLesson && <BrowserRecoveryAction candidate={recoveryCandidate} onRecover={onRecover} />}
                    </div>
                    <label className="flex items-center gap-2 text-sm font-bold text-slate-600" data-testid="getting-started-hide-session">
                        <input type="checkbox" checked={hideForSession} onChange={event => onHideForSessionChange(event.currentTarget.checked)}/>
                        Don&apos;t show again this session
                    </label>
                </div>
            </>}
        </section>
    </div>;
};
