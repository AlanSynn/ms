import { useEffect, useRef } from "react";
import type { AssemblySceneFrame as AssemblySceneFrameModel } from "../../../utils/assemblySceneFrame";
import type { PlaybackClock } from "../../../runtime/playback/externalPlaybackClock";
import { fabricationPartDisplayLabel } from "../../../utils/fabricationContract";

const coordText = (coords: string[]) => (coords.length ? coords.join(" · ") : "None");
const frameBoardText = (frame: AssemblySceneFrameModel) =>
  coordText(
    frame.activeBoardCoords.length
      ? frame.activeBoardCoords
      : frame.mechanismContract?.boardCoordinate
        ? [frame.mechanismContract.boardCoordinate]
        : [],
  );

/** The fill is as wide as its track and slides in: a move then needs no new layout of the page. */
const fillPlace = (progress: number) => `translateX(${(progress - 1) * 100}%)`;

/**
 * How often playback sends the fill on. It glides there by a transition (index.html): moved by script in every
 * frame, it makes the browser list the layers of the whole page again each time.
 */
const FILL_INTERVAL_MS = 100;

export const AssemblySceneFrame = ({
  frame,
  playbackClock,
}: {
  frame: AssemblySceneFrameModel;
  playbackClock?: PlaybackClock;
}) => {
  const rootRef = useRef<HTMLElement>(null);
  const fillRef = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!playbackClock) return;
    let sentAt = -Infinity;
    let sentFrom = 0;
    const sendFill = (playing: boolean) => {
      const progress = playbackClock.getPhase() / (Math.PI * 2);
      // It goes on as far as in the last interval, so it arrives together with the step.
      const next = playing && progress > sentFrom ? Math.min(1, 2 * progress - sentFrom) : progress;
      sentFrom = progress;
      rootRef.current?.setAttribute("data-progress", String(Math.round(progress * 100)));
      if (fillRef.current) fillRef.current.style.transform = fillPlace(next);
    };
    const stopFollowing = playbackClock.subscribe(({ elapsedMs, time }) => {
      const playing = elapsedMs > 0;
      if (playing && time - sentAt < FILL_INTERVAL_MS) return;
      sentAt = time;
      sendFill(playing);
    });
    const stopWatching = playbackClock.subscribeRunning(() => sendFill(false));
    return () => {
      stopFollowing();
      stopWatching();
    };
  }, [playbackClock]);

  return <section
    ref={rootRef}
    className="assembly-scene-frame assembly-readonly-step-strip"
    data-testid="assembly-readonly-step-strip"
    data-assembly-frame-version={frame.version}
    data-assembly-frame-kind={frame.kind}
    data-step-phase={frame.phase}
    data-assembly-motion-kind={frame.motion}
    data-assembly-explode-axis={frame.explodeAxis}
    data-board-mode={frame.boardMode}
    data-progress={Math.round(frame.progress * 100)}
    data-active-board-coords={frame.activeBoardCoords.join(",")}
    data-floating-reference-coords={frame.floatingReferenceCoords.join(",")}
    data-active-part-ids={frame.activePartIds.join(",")}
    data-mechanism-scene-contract-version={frame.mechanismContract?.version ?? ""}
    data-mechanism-scene-contract-mechanism-id={frame.mechanismContract?.mechanismId ?? ""}
    data-mechanism-scene-contract-stack-source={frame.mechanismContract?.stackSource ?? ""}
    data-mechanism-scene-contract-layer-count={frame.mechanismContract?.layers.length ?? 0}
    aria-label="Assembly scene step"
  >
    <div className="assembly-scene-frame-head">
      <div>
        <p className="section-title">Step {frame.stepIndex}</p>
        <h3>{frame.label}</h3>
      </div>
      <span className="badge">{frame.phase === "cut-object" ? "Cut" : frame.motion === "scrub_time" ? "Test" : frame.explodeAxis === "z" ? "Add" : "Place"}</span>
    </div>
    <p className="assembly-scene-instruction">{frame.instruction}</p>
    {frame.check && <p className="assembly-scene-check">Check: {frame.check}</p>}
    <div className="assembly-visual-progress" data-testid="assembly-visual-progress" aria-hidden="true">
      <span ref={fillRef} style={{ transform: fillPlace(frame.progress) }} />
    </div>
    {/* The label shares the row with the board and part counts, so the card stays short at 125-150% zoom. */}
    <div className="assembly-scene-meta">
      <strong
        className="assembly-scene-sensemaking"
        data-testid="assembly-scene-sensemaking"
        data-sensemaking-evidence={frame.mechanismContract ? "fabrication stack drives the Three build scene" : "character parts use the same Three build scene"}
      >
        {frame.kind === "mechanism" ? "Mechanism stack"
          : frame.phase === "cut-object" || frame.phase === "place-object" ? "Object placement"
          : "Character pins"}
      </strong>
      {frame.boardMode !== "hidden" && <span data-testid="assembly-active-board-coords">Board: {frameBoardText(frame)}</span>}
      {frame.floatingReferenceCoords.length > 0 && <span data-testid="assembly-floating-references">Refs: {coordText(frame.floatingReferenceCoords)}</span>}
      <span>Parts: {frame.visibleParts.length}</span>
    </div>
    <div className="assembly-scene-part-list" data-testid="assembly-scene-part-list">
      {frame.visibleParts.map((part) => (
        <span key={part.id} data-active={part.active ? "true" : "false"} data-part-role={part.role} data-part-code={part.label}>
          {/* A board hole such as G3 or L4 reads like the code of a gear or a link. */}
          {part.role === "board" ? part.label : fabricationPartDisplayLabel(part.label)}
        </span>
      ))}
    </div>
  </section>;
};
