import { useEffect, useMemo, useRef } from "react";

import type { PlaybackClock } from "../../../runtime/playback/externalPlaybackClock";
import type { BuildPlanV1 } from "../../../utils/buildPlan";
import { kitLayoutForPlan, type KitLayoutV1 } from "../../../utils/kitLayout";
import { ACTION_COLORS, HINGE_COLORS, KIT_BEAM_COLOR, PATH_COLORS, SCENE_BACKGROUND } from "../../../utils/sceneColors";
import { KitBlockedState } from "./KitBlockedState";

const finiteFrame = ({ frame }: KitLayoutV1) =>
  [frame.xMm, frame.yMm, frame.widthMm, frame.heightMm].every(Number.isFinite) && frame.widthMm > 0 && frame.heightMm > 0;

/**
 * The design board's holes at the kit's spacing, named the way the steps name them: a column
 * letter and a row number (utils/coordinates.ts). Only holes inside the sheet are drawn, and the
 * label bands along the top and left edges stay clear of holes.
 */
const boardGrid = (layout: KitLayoutV1, cells: number, text: number) => {
  const centre = (cells - 1) / 2;
  const { xMm, yMm, widthMm, heightMm } = layout.frame;
  const band = text * 2;
  const indices = Array.from({ length: Math.max(0, cells) }, (_, index) => index);
  const cols = indices
    .map((col) => ({ label: String.fromCharCode(65 + col), xMm: (col - centre) * layout.pitchMm }))
    .filter(({ xMm: x }) => x >= xMm + band && x <= xMm + widthMm - text / 2);
  const rows = indices
    .map((row) => ({ label: String(row + 1), yMm: (centre - row) * layout.pitchMm }))
    .filter(({ yMm: y }) => y >= yMm + band && y <= yMm + heightMm - text / 2);
  return { cols, rows };
};

/**
 * The kit layout sheet on screen (docs/kit-pilot.md): the same data as the
 * printed sheet, in kit millimetres, y down like SVG. Blueprint shows it whole;
 * Assembly highlights the ground-beam holes of the current step, and the
 * highlight pulses while Play runs. A blocked build shows the kit and its
 * blockers instead, and a build with nothing to place asks for a mechanism.
 */
export const KitLayoutView = ({
  plan,
  highlightHoles = [],
  testId = "kit-layout",
  playbackClock,
  playing = false,
}: {
  plan: BuildPlanV1;
  highlightHoles?: readonly number[];
  testId?: string;
  playbackClock?: PlaybackClock;
  playing?: boolean;
}) => {
  const layout = useMemo(() => kitLayoutForPlan(plan), [plan]);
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
  }, [layout, playbackClock, playing]);

  const build = plan.kitBuild;
  if (build?.blockers.length) {
    return (
      <div className="blueprint-empty-state">
        <KitBlockedState build={build} testId={`${testId}-blocked`} />
      </div>
    );
  }
  if (!layout || !finiteFrame(layout)) {
    return (
      <div className="blueprint-empty-state" data-testid={`${testId}-empty`} data-kit-pilot="layout">
        Add a mechanism.
      </div>
    );
  }
  const { frame, beam } = layout;
  // Labels and lines keep one on-screen size whatever the kit's scale.
  const text = Math.max(frame.widthMm, frame.heightMm) / 40;
  const line = text / 8;
  const ink = HINGE_COLORS.ring;
  const highlighted = new Set(highlightHoles);
  const board = build?.ground?.kind === "board" ? boardGrid(layout, plan.profile.boardCells, text) : undefined;
  const side = beam
    ? (() => {
        const length = Math.hypot(beam.endMm.x - beam.startMm.x, beam.endMm.y - beam.startMm.y) || 1;
        return { x: -(beam.endMm.y - beam.startMm.y) / length, y: (beam.endMm.x - beam.startMm.x) / length };
      })()
    : { x: -1, y: 0 };
  const reach = beam ? layout.pitchMm / 2 - beam.widthMm / 2 : 0;
  const direction = { x: side.y, y: -side.x };
  const holeLabelOffset = (beam?.widthMm ?? 0) / 2 + text;
  const highlightRing = layout.holeDiameterMm / 2 + line * 3;
  return (
    <svg
      className="kit-layout-view"
      data-testid={testId}
      data-kit-pilot="layout"
      data-highlight-holes={[...highlighted].join(" ")}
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
            <text key={`col-${col.label}`} data-board-col={col.label} x={col.xMm} y={frame.yMm + text} fontSize={text} textAnchor="middle" dominantBaseline="central">
              {col.label}
            </text>
          ))}
          {board.rows.map((row) => (
            <text key={`row-${row.label}`} data-board-row={row.label} x={frame.xMm + text} y={row.yMm} fontSize={text} textAnchor="middle" dominantBaseline="central">
              {row.label}
            </text>
          ))}
          {board.cols.flatMap((col) =>
            board.rows.map((row) => (
              <circle
                key={`${col.label}${row.label}`}
                data-board-hole={`${col.label}${row.label}`}
                cx={col.xMm}
                cy={row.yMm}
                r={layout.holeDiameterMm / 2}
                fill="#ffffff"
                stroke={ink}
                strokeWidth={line}
              />
            )),
          )}
        </g>
      )}
      {beam && (
        <line
          x1={beam.startMm.x - direction.x * reach}
          y1={beam.startMm.y - direction.y * reach}
          x2={beam.endMm.x + direction.x * reach}
          y2={beam.endMm.y + direction.y * reach}
          stroke={KIT_BEAM_COLOR}
          strokeWidth={beam.widthMm}
          strokeLinecap="round"
        />
      )}
      <g ref={pulseRef} data-testid={`${testId}-highlight`} fill="none" stroke={ACTION_COLORS.base} strokeWidth={line * 2}>
        {beam?.holes
          .filter((hole) => highlighted.has(hole.number))
          .map((hole) => <circle key={hole.number} cx={hole.xMm} cy={hole.yMm} r={highlightRing} />)}
      </g>
      {beam && (
        <g data-testid={`${testId}-beam`}>
          {beam.holes.map((hole) => (
            <g key={hole.number} data-hole={hole.number} data-used={hole.used || undefined} data-highlight={highlighted.has(hole.number) || undefined}>
              <circle
                cx={hole.xMm}
                cy={hole.yMm}
                r={layout.holeDiameterMm / 2}
                fill={hole.used ? HINGE_COLORS.core : "#ffffff"}
                stroke={ink}
                strokeWidth={line}
              />
              <text
                x={hole.xMm + side.x * holeLabelOffset}
                y={hole.yMm + side.y * holeLabelOffset}
                fontSize={text}
                textAnchor="middle"
                dominantBaseline="central"
                fill={ink}
              >
                {hole.number}
              </text>
            </g>
          ))}
        </g>
      )}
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
      {layout.gears.map((gear) => (
        <g key={gear.id} data-gear={gear.id}>
          <circle cx={gear.xMm} cy={gear.yMm} r={gear.pitchRadiusMm} fill="none" stroke={ink} strokeWidth={line} strokeDasharray={`${line * 4} ${line * 3}`} />
          <text x={gear.xMm} y={gear.yMm + gear.pitchRadiusMm + text * 1.2} fontSize={text} textAnchor="middle" fill={ink}>
            {gear.printed ? `${gear.label} (printed)` : gear.label}
          </text>
        </g>
      ))}
      {layout.pivots.map((pivot) => (
        <circle
          key={pivot.id}
          data-pivot={pivot.id}
          cx={pivot.xMm}
          cy={pivot.yMm}
          r={text * 0.45}
          fill={HINGE_COLORS.core}
          stroke={ink}
          strokeWidth={line * 1.5}
        />
      ))}
      {layout.characterPins.map((pin) => {
        const arm = text * 0.7;
        const away = pin.groundHole !== undefined ? { x: -side.x, y: -side.y } : { x: -1, y: 0 };
        const offset = pin.groundHole !== undefined ? holeLabelOffset : text;
        return (
          <g key={pin.id} data-character-pin={pin.id} stroke={ink} strokeWidth={line * 1.5}>
            <circle cx={pin.xMm} cy={pin.yMm} r={text * 0.5} fill="none" />
            <path d={`M${pin.xMm - arm} ${pin.yMm}H${pin.xMm + arm}M${pin.xMm} ${pin.yMm - arm}V${pin.yMm + arm}`} />
            <text
              x={pin.xMm + away.x * offset}
              y={pin.yMm + away.y * offset}
              fontSize={text}
              textAnchor={Math.abs(away.x) < 0.5 ? "middle" : away.x > 0 ? "start" : "end"}
              dominantBaseline="central"
              fill={ink}
              stroke="none"
            >
              {`${pin.partName} pin`}
            </text>
          </g>
        );
      })}
    </svg>
  );
};
