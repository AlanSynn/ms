import { useEffect, useMemo, useRef, useState } from "react";

import type { ClassroomMechanismUseExample } from "../../utils/classroomContent";
import {
  CLASSROOM_COPY,
  formatClassroomUseExampleLabel,
  youtubeNoCookieEmbedUrl,
} from "../../utils/classroomContent";
import { defaultPhysicalKit } from "../../utils/coordinates";
import {
  createMechanismFitContext,
  fitMechanismSimulationWithContext,
} from "../../utils/mechanismPreview";
import { createDefaultMechanism } from "../../utils/project";
import { MechanismLinkagePreview } from "../stages/foundry/MechanismLinkagePreview";
import { MOVING_MARKS, turnKeyframes } from "./classroomLoopMotion";

const TURN_MS = 1200 * Math.PI * 2;
/** The still picture, for reduced motion and as the start of the loop. */
const DRAWN_PHASE = Math.PI / 5;
/** The loop moves while at least this part of it can be seen. */
const SEEN_PART = 0.5;

const usePrefersReducedMotion = () => {
  const [reducedMotion, setReducedMotion] = useState(false);

  useEffect(() => {
    if (typeof window === "undefined" || !window.matchMedia) return;
    const mediaQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setReducedMotion(mediaQuery.matches);
    update();
    mediaQuery.addEventListener("change", update);
    return () => mediaQuery.removeEventListener("change", update);
  }, []);

  return reducedMotion;
};

const ClassroomGeneratedLoop = ({
  example,
}: {
  example: ClassroomMechanismUseExample;
}) => {
  const reducedMotion = usePrefersReducedMotion();
  // Moving content that starts by itself can be paused (WCAG 2.2.2); the loop resumes where it stopped.
  const [paused, setPaused] = useState(false);
  const [seen, setSeen] = useState(false);
  const loopRef = useRef<SVGSVGElement>(null);
  const motionRef = useRef<Animation[]>([]);
  const { pathD, drawingAt, drawing } = useMemo(() => {
    const mechanism = createDefaultMechanism(example.mechanismType, `classroom-${example.mechanismType}-loop`);
    const kit = defaultPhysicalKit();
    const context = createMechanismFitContext(mechanism, 160, 96, 56);
    const drawingAt = (phase: number) => MechanismLinkagePreview({
      mechanism,
      simulation: fitMechanismSimulationWithContext(mechanism, phase, context),
      kit,
      testId: "classroom-generated-loop-linkage",
      compact: true,
    });
    return { pathD: context.pathD, drawingAt, drawing: drawingAt(DRAWN_PHASE) };
  }, [example.mechanismType]);

  useEffect(() => {
    const observer = new IntersectionObserver(
      (entries) => setSeen(entries[entries.length - 1].intersectionRatio >= SEEN_PART),
      { threshold: SEEN_PART },
    );
    observer.observe(loopRef.current!);
    return () => observer.disconnect();
  }, []);

  // The browser plays the turn by itself: no script runs for a frame, and a hidden page stops it.
  const moving = seen && !paused && !reducedMotion;
  useEffect(() => () => {
    motionRef.current.forEach((motion) => motion.cancel());
    motionRef.current = [];
  }, [drawingAt, reducedMotion]);
  useEffect(() => {
    if (moving && !motionRef.current.length) {
      const marks = loopRef.current!.querySelectorAll(MOVING_MARKS);
      motionRef.current = turnKeyframes(drawingAt, DRAWN_PHASE).flatMap((frames, index) =>
        frames.some((frame) => frame.transform !== frames[0].transform)
          ? marks[index].animate(frames, {
              duration: TURN_MS,
              iterations: Infinity,
              iterationStart: DRAWN_PHASE / (Math.PI * 2),
            })
          : []);
    }
    motionRef.current.forEach((motion) => (moving ? motion.play() : motion.pause()));
  }, [drawingAt, moving]);

  return (
    <div className="classroom-loop">
      <svg
        ref={loopRef}
        viewBox="0 0 160 96"
        role="img"
        aria-label={`${example.label} generated mechanism loop`}
        className="classroom-generated-loop mechanism-choice-sim"
        data-testid="classroom-generated-loop"
        data-clip-slot={example.clipSlot}
        data-mechanism-type={example.mechanismType}
        data-renderer-source="MechanismLinkagePreview"
        data-reduced-motion={reducedMotion ? "true" : "false"}
        data-loop-paused={paused ? "true" : "false"}
      >
        <path
          d={pathD}
          fill="none"
          stroke="#7c3aed"
          strokeWidth="3"
          strokeLinecap="round"
          opacity="0.65"
        />
        {drawing}
        <text x="10" y="89" fill="#5f6771" fontSize="9" fontWeight="700">
          {CLASSROOM_COPY.generatedLoopLabel}
        </text>
      </svg>
      {!reducedMotion && (
        <button
          type="button"
          className="chip classroom-loop-toggle"
          data-testid="classroom-generated-loop-toggle"
          aria-label={paused ? "Play example" : "Pause example"}
          onClick={() => setPaused((value) => !value)}
        >
          {paused ? "Play" : "Pause"}
        </button>
      )}
    </div>
  );
};

export const ClassroomExampleVideo = ({
  example,
  showQuestion = true,
}: {
  example?: ClassroomMechanismUseExample;
  /** Off where the stage already shows the lesson question, so it appears once. */
  showQuestion?: boolean;
}) => {
  const [open, setOpen] = useState(false);
  const [videoStatus, setVideoStatus] = useState<"idle" | "loading" | "loaded" | "fallback">("idle");
  const embedUrl = example?.youtubeId && example.reviewed
    ? youtubeNoCookieEmbedUrl(example.youtubeId)
    : undefined;

  useEffect(() => {
    if (!open || !embedUrl || videoStatus !== "loading") return;
    const timeout = window.setTimeout(() => {
      setVideoStatus((status) => (status === "loading" ? "fallback" : status));
    }, 1600);
    return () => window.clearTimeout(timeout);
  }, [embedUrl, open, videoStatus]);

  const toggleVideo = () => {
    setOpen((next) => {
      const openNext = !next;
      setVideoStatus(openNext ? "loading" : "idle");
      return openNext;
    });
  };

  if (!example) return null;

  return (
    <div
      className="rounded-2xl border border-slate-200 bg-white p-3 text-sm text-slate-600"
      data-testid="classroom-example-video"
      data-video-source="generated-local"
      data-optional-video={embedUrl ? "youtube-nocookie" : "none"}
    >
      <div className="flex items-start justify-between gap-3">
        <div>
          <div className="font-bold text-slate-800">{CLASSROOM_COPY.useExampleTitle}</div>
          <span className="classroom-use-label">
            {formatClassroomUseExampleLabel(example)}
          </span>
        </div>
        {embedUrl && (
          <button
            type="button"
            className="chip"
            data-testid="classroom-example-video-toggle"
            data-youtube-id={example.youtubeId}
            aria-expanded={open}
            onClick={toggleVideo}
          >
            {CLASSROOM_COPY.watchExample}
          </button>
        )}
      </div>
      <p className="mt-2 text-sm text-slate-600">{example.generatedSummary}</p>
      <div className="classroom-cue">
        Look: {example.lookAt}
      </div>
      {showQuestion && (
        <p className="classroom-cue">
          Think: {example.studentQuestion}
        </p>
      )}
      <ClassroomGeneratedLoop example={example} />
      {open && embedUrl && (
        <div className="mt-3 overflow-hidden rounded-2xl border border-slate-200 bg-slate-950">
          <iframe
            data-testid="classroom-example-video-frame"
            title={`${example.label} optional example video`}
            src={embedUrl}
            loading="lazy"
            allow="fullscreen; picture-in-picture"
            sandbox="allow-scripts allow-same-origin allow-presentation"
            referrerPolicy="strict-origin-when-cross-origin"
            allowFullScreen
            onLoad={() => setVideoStatus("loaded")}
            onError={() => setVideoStatus("fallback")}
            className="aspect-video w-full"
          />
          <div
            className="p-3 text-sm font-bold text-white"
            data-testid="classroom-video-fallback"
            data-video-status={videoStatus}
          >
            {videoStatus === "fallback"
              ? CLASSROOM_COPY.videoUnavailable
              : CLASSROOM_COPY.videoOptional}
          </div>
        </div>
      )}
    </div>
  );
};
