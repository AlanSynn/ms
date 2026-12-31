import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import type { PlaybackClock } from "../../../runtime/playback/externalPlaybackClock";
import type { Point, ProjectState } from "../../../types";
import type { BuildPlanV1 } from "../../../utils/buildPlan";
import { validStateFor } from "../../../utils/kinematics";
import { SCENE_PX_PER_MM } from "../../../utils/coordinates";
import { boardGrid, kitLayoutForPlan, withKitLayoutLabels, type KitLayoutV1 } from "../../../utils/kitLayout";
import { mechanismParts, PART_COLORS, partEnds, placeParts } from "../../../utils/mechanismParts";
import { boardFitContext, fitMechanismSimulationWithContext } from "../../../utils/mechanismPreview";
import { ACTION_COLORS, HINGE_COLORS, KIT_BEAM_COLOR, PATH_COLORS, SCENE_BACKGROUND } from "../../../utils/sceneColors";
import { MechanismDrawing } from "../../ui/MechanismDrawing";
import { BlueprintPieces, heldOutline, pieceIdOf } from "./BlueprintPieceArtwork";

/** The pieces lie in front of the mechanism. They are pale, so that it and the ground beam can be read through them. */
const PIECE_OPACITY = 0.35;
/** What a later step adds. It shows where the build goes. */
const LATER_OPACITY = 0.12;

type Dot = Point & { radius: number };

/** The frame around these dots, with half a hole spacing of room. */
const frameAround = (dots: readonly Dot[], room: number): KitLayoutV1["frame"] => {
  const left = Math.min(...dots.map(({ x, radius }) => x - radius)) - room;
  const top = Math.min(...dots.map(({ y, radius }) => y - radius)) - room;
  const right = Math.max(...dots.map(({ x, radius }) => x + radius)) + room;
  const bottom = Math.max(...dots.map(({ y, radius }) => y + radius)) + room;
  return { xMm: left, yMm: top, widthMm: right - left, heightMm: bottom - top };
};

/** A mechanism where it stands on the ground, in kit millimetres, and the room that each of its parts takes. */
const mechanismOnGround = ({ mechanisms, profile: kit, kitBuild }: BuildPlanV1) => {
  const mechanism = mechanisms[0]?.mechanism;
  if (!mechanism || !kitBuild) return undefined;
  const { state, scale, driveAngleRad } = fitMechanismSimulationWithContext(mechanism, validStateFor(mechanism).phase, boardFitContext(kitBuild.scale));
  const simulation = { state, scale, driveAngleRad };
  const parts = mechanismParts(mechanism, kit);
  const bands = placeParts(parts, mechanism, simulation).map((place, index) => {
    const line = partEnds(parts[index], place, scale);
    return { line, radius: line[0].radius };
  });
  return { drawn: { mechanism, kit, simulation }, bands };
};

/** The steps name holes by their numbers, so these stay readable on a small screen too. */
const MIN_LABEL_PX = 13;

/**
 * What the sheet of a plan shows, with what is built on it, or nothing when there is nothing to lay out. `pxPerMm` is how large
 * the screen shows it, once that is known.
 */
const drawingForPlan = (plan: BuildPlanV1, pxPerMm?: number) => {
  const marks = kitLayoutForPlan(plan);
  if (!marks) return undefined;
  const { beam, behind, characterPins, paths, pitchMm } = marks;
  const { drawn, bands = [] } = mechanismOnGround(plan) ?? {};
  const perMm = SCENE_PX_PER_MM / plan.kitBuild!.scale;
  const dots = (points: readonly Point[], radius: number) => points.map(({ x, y }): Dot => ({ x, y, radius }));
  const layout = {
    ...marks,
    frame: frameAround([
      ...[...behind, ...(beam ? [beam] : [])].flatMap(({ startMm, endMm }) => dots([startMm, endMm], pitchMm / 2)),
      ...characterPins.flatMap(({ xMm, yMm }) => dots([{ x: xMm, y: yMm }], 0)),
      ...paths.flatMap(({ pointsMm }) => dots(pointsMm, 0)),
      ...bands.flatMap(({ line, radius }) => dots(line, radius)),
      ...[...plan.character.parts, ...plan.objects.parts].flatMap(piece => dots(heldOutline(piece, plan.mechanisms[0]).map(({ x, y }) => ({ x: x / perMm, y: -y / perMm })), 0)),
    ], pitchMm / 2),
  };
  // Labels and lines keep one on-screen size whatever the kit's scale, and the numbers of a long beam stay apart.
  const text = Math.min(Math.max(layout.frame.widthMm / 40, layout.frame.heightMm / 40, pxPerMm ? MIN_LABEL_PX / pxPerMm : 0), layout.pitchMm * 0.8);
  const board = plan.kitBuild?.ground?.kind === "board" ? boardGrid(layout, plan.profile.boardCells, text) : undefined;
  const boardMarks = board ? [...board.cols, ...board.rows, ...board.holes].map((mark) => ({ line: [mark], radius: layout.holeDiameterMm / 2 })) : [];
  return { text, board, drawn, layout: withKitLayoutLabels(layout, text, [...bands, ...boardMarks]) };
};

/**
 * A kit build from the front (docs/kit-pilot.md): the marks of the printed layout sheet, and what is built on them, in kit
 * millimetres, y down like SVG. Blueprint and every step of Assembly show the same picture; Assembly gives the parts of the
 * step the color of an action and rings the holes of the ground beam that it needs, and the rings pulse while Play runs.
 * What a later step adds is only a trace, so the picture grows from step to step.
 * A blocked build shows nothing, and a build with nothing to place asks for a mechanism.
 */
export const KitLayoutView = ({
  plan,
  project,
  activePartIds = [],
  activeBeamIds = [],
  activePieceIds = [],
  later,
  highlightHoles = [],
  highlightCrossHoles = [],
  testId = "kit-layout",
  playbackClock,
  playing = false,
}: {
  plan: BuildPlanV1;
  project: ProjectState;
  activePartIds?: readonly string[];
  /** The beams behind the ground beam that the step adds. */
  activeBeamIds?: readonly string[];
  /** The character's pieces and the objects that the step adds. */
  activePieceIds?: readonly string[];
  /** What the steps after this one add. */
  later?: { partIds: readonly string[]; beamIds: readonly string[]; hasPieces: boolean };
  highlightHoles?: readonly number[];
  highlightCrossHoles?: readonly number[];
  testId?: string;
  playbackClock?: PlaybackClock;
  playing?: boolean;
}) => {
  const [pxPerMm, setPxPerMm] = useState<number>();
  const drawing = useMemo(() => drawingForPlan(plan, pxPerMm), [plan, pxPerMm]);
  const { widthMm = 0, heightMm = 0 } = drawing?.layout.frame ?? {};
  const sheetRef = useCallback((svg: SVGSVGElement | null) => {
    if (!svg) return;
    // In tenths, so that dragging a window edge does not place the labels anew at every pixel.
    const observer = new ResizeObserver(([{ contentRect: { width, height } }]) =>
      setPxPerMm(Math.max(0.1, Math.round(Math.min(width / widthMm, height / heightMm) * 10) / 10)));
    observer.observe(svg);
    return () => observer.disconnect();
  }, [widthMm, heightMm]);
  const pulseRef = useRef<SVGGElement>(null);
  useEffect(() => {
    const node = pulseRef.current;
    if (!node || !playbackClock || !playing) return;
    const update = (phase: number) => {
      const progress = (((phase / (Math.PI * 2)) % 1) + 1) % 1;
      node.setAttribute("data-progress", String(Math.round(progress * 100)));
      node.setAttribute("opacity", String(0.35 + (0.65 * (1 + Math.cos(phase))) / 2));
    };
    update(playbackClock.getPhase());
    const unsubscribe = playbackClock.subscribe((frame) => update(frame.phase));
    return () => {
      unsubscribe();
      node.removeAttribute("opacity");
      node.setAttribute("data-progress", "0");
    };
  }, [drawing, playbackClock, playing]);

  // A blocked build has nothing to lay out; its fixes are in the left pane and the status bar.
  if (plan.kitBuild?.blockers.length) {
    return <div className="blueprint-empty-state" data-testid={`${testId}-blocked`} data-kit-pilot="layout" />;
  }
  if (!drawing) {
    return (
      <div className="blueprint-empty-state" data-testid={`${testId}-empty`} data-kit-pilot="layout">
        Add a mechanism.
      </div>
    );
  }
  const { layout, text, board, drawn } = drawing;
  const { scale } = plan.kitBuild!;
  const { frame, beam } = layout;
  const line = text / 8;
  const ink = HINGE_COLORS.ring;
  /** By the beam that has them. */
  const highlighted: Partial<Record<string, readonly number[]>> = { beam: highlightHoles, cross: highlightCrossHoles };
  const highlightRing = layout.holeDiameterMm / 2 + line * 3;
  return (
    <svg
      ref={sheetRef}
      className="kit-layout-view"
      data-testid={testId}
      data-kit-pilot="layout"
      data-highlight-holes={[...new Set(highlightHoles)].join(" ")}
      role="img"
      aria-label={`${layout.kitName} layout`}
      viewBox={`${frame.xMm} ${frame.yMm} ${frame.widthMm} ${frame.heightMm}`}
      preserveAspectRatio="xMidYMid meet"
      width="100%"
      height="100%"
      style={{ background: SCENE_BACKGROUND }}
    >
      {board && (
        <g data-testid={`${testId}-board`} fill={ink}>
          {board.cols.map((col) => (
            <text key={`col-${col.label}`} data-board-col={col.label} x={col.x} y={col.y} fontSize={text} textAnchor="middle" dominantBaseline="central">
              {col.label}
            </text>
          ))}
          {board.rows.map((row) => (
            <text key={`row-${row.label}`} data-board-row={row.label} x={row.x} y={row.y} fontSize={text} textAnchor="middle" dominantBaseline="central">
              {row.label}
            </text>
          ))}
          {board.holes.map((hole) => (
            <circle
              key={hole.label}
              data-board-hole={hole.label}
              cx={hole.x}
              cy={hole.y}
              r={layout.holeDiameterMm / 2}
              fill="#ffffff"
              stroke={ink}
              strokeWidth={line}
            />
          ))}
        </g>
      )}
      {[...layout.behind, ...(beam ? [{ ...beam, id: "beam" }] : [])].map((strip) => {
        const span = { x: strip.endMm.x - strip.startMm.x, y: strip.endMm.y - strip.startMm.y };
        // Round caps add half the strip width, so the strip ends half a hole spacing past its end holes.
        const reach = (layout.pitchMm - strip.widthMm) / 2 / (Math.hypot(span.x, span.y) || 1);
        const ends = {
          x1: strip.startMm.x - span.x * reach,
          y1: strip.startMm.y - span.y * reach,
          x2: strip.endMm.x + span.x * reach,
          y2: strip.endMm.y + span.y * reach,
          strokeLinecap: "round" as const,
        };
        return (
          <g key={strip.id} data-testid={`${testId}-${strip.id}`} opacity={later?.beamIds.includes(strip.id) ? LATER_OPACITY : undefined}>
            {/* An edge, so that a beam can be told from the one behind it. */}
            {layout.behind.length > 0 && <line {...ends} stroke={activeBeamIds.includes(strip.id) ? ACTION_COLORS.base : ink} strokeWidth={strip.widthMm + line} />}
            <line {...ends} stroke={KIT_BEAM_COLOR} strokeWidth={strip.widthMm - (layout.behind.length ? line : 0)} />
            {strip.holes.map((hole) => (
              <g key={hole.number} data-hole={hole.number} data-used={hole.used || undefined} data-highlight={highlighted[strip.id]?.includes(hole.number) || undefined}>
                <circle
                  cx={hole.xMm}
                  cy={hole.yMm}
                  r={layout.holeDiameterMm / 2}
                  fill={hole.used ? HINGE_COLORS.core : "#ffffff"}
                  stroke={ink}
                  strokeWidth={line}
                />
              </g>
            ))}
          </g>
        );
      })}
      {drawn && (
        <MechanismDrawing
          {...drawn}
          colorOf={({ id, kind }) => (activePartIds.includes(id) ? ACTION_COLORS.base : PART_COLORS[kind])}
          opacityOf={({ id }) => (later?.partIds.includes(id) ? LATER_OPACITY : undefined)}
          testId={`${testId}-mechanism`}
        />
      )}
      <g opacity={later?.hasPieces ? LATER_OPACITY : PIECE_OPACITY} transform={`scale(${scale})`}>
        <BlueprintPieces buildPlan={plan} project={project} mechanism={plan.mechanisms[0]} holeDiameterMm={layout.holeDiameterMm / scale} />
      </g>
      <g data-testid={`${testId}-active-pieces`} fill="none" stroke={ACTION_COLORS.base} strokeWidth={line * 3} strokeLinejoin="round">
        {[...plan.character.parts, ...plan.objects.parts].filter((piece) => activePieceIds.includes(pieceIdOf(piece))).map((piece) => (
          <polygon key={piece.ref} points={heldOutline(piece, plan.mechanisms[0]).map(({ x, y }) => `${(x * scale) / SCENE_PX_PER_MM},${(-y * scale) / SCENE_PX_PER_MM}`).join(" ")} />
        ))}
      </g>
      {layout.paths.map((path) => {
        const points = path.pointsMm.map((point) => `${point.x},${point.y}`).join(" ");
        const Shape = path.closed ? "polygon" : "polyline";
        // A path is a violet core, a white band beside it, and an ink edge outside (DESIGN.md).
        return (
          <g key={path.id} data-path={path.id} fill="none" strokeLinejoin="round" strokeLinecap="round">
            <Shape points={points} stroke={PATH_COLORS.edge} strokeWidth={line * 5} />
            <Shape points={points} stroke={PATH_COLORS.casing} strokeWidth={line * 3.5} />
            <Shape points={points} stroke={PATH_COLORS.core} strokeWidth={line * 2} />
          </g>
        );
      })}
      {layout.characterPins.map((pin) => {
        const arm = text * 0.7;
        return (
          <g key={pin.id} data-character-pin={pin.id} fill="none" stroke={ink} strokeWidth={line * 1.5}>
            <circle cx={pin.xMm} cy={pin.yMm} r={text * 0.5} />
            <path d={`M${pin.xMm - arm} ${pin.yMm}H${pin.xMm + arm}M${pin.xMm} ${pin.yMm - arm}V${pin.yMm + arm}`} />
          </g>
        );
      })}
      <g ref={pulseRef} data-testid={`${testId}-highlight`} fill="none" stroke={ACTION_COLORS.base} strokeWidth={line * 2}>
        {[...layout.behind, ...(beam ? [{ ...beam, id: "beam" }] : [])].flatMap(({ id, holes }) => holes
          .filter((hole) => highlighted[id]?.includes(hole.number))
          .map((hole) => <circle key={`${id}-${hole.number}`} cx={hole.xMm} cy={hole.yMm} r={highlightRing} />))}
      </g>
      {/* On top of everything, each with an edge in the sheet's color, so that a line behind it does not run through its letters. */}
      <g fill={ink} stroke={SCENE_BACKGROUND} strokeWidth={line * 3} strokeLinejoin="round" paintOrder="stroke" fontSize={text} textAnchor="middle" dominantBaseline="central">
        {layout.labels.map((label) => (
          <text key={label.id} data-label={label.id} x={label.xMm} y={label.yMm}>
            {label.text}
          </text>
        ))}
      </g>
    </svg>
  );
};
