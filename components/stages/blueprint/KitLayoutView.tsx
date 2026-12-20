import type { BuildPlanV1 } from "../../../utils/buildPlan";
import { kitLayoutForPlan } from "../../../utils/kitLayout";
import { ACTION_COLORS, HINGE_COLORS, KIT_BEAM_COLOR, PATH_COLORS, SCENE_BACKGROUND } from "../../../utils/sceneColors";

/**
 * The kit layout sheet on screen (docs/kit-pilot.md): the same data as the
 * printed sheet, in kit millimetres, y down like SVG. Blueprint shows it whole;
 * Assembly highlights the ground-beam holes of the current step.
 */
export const KitLayoutView = ({
  plan,
  highlightHoles = [],
  testId = "kit-layout",
}: {
  plan: BuildPlanV1;
  highlightHoles?: readonly number[];
  testId?: string;
}) => {
  const layout = kitLayoutForPlan(plan);
  if (!layout) return null;
  const { frame, beam } = layout;
  // Labels and lines keep one on-screen size whatever the kit's scale.
  const text = Math.max(frame.widthMm, frame.heightMm) / 40;
  const line = text / 8;
  const ink = HINGE_COLORS.ring;
  const highlighted = new Set(highlightHoles);
  const side = beam
    ? (() => {
        const length = Math.hypot(beam.endMm.x - beam.startMm.x, beam.endMm.y - beam.startMm.y) || 1;
        return { x: -(beam.endMm.y - beam.startMm.y) / length, y: (beam.endMm.x - beam.startMm.x) / length };
      })()
    : { x: -1, y: 0 };
  const reach = beam ? layout.pitchMm / 2 - beam.widthMm / 2 : 0;
  const direction = { x: side.y, y: -side.x };
  const holeLabelOffset = (beam?.widthMm ?? 0) / 2 + text;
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
      {beam && (
        <g data-testid={`${testId}-beam`}>
          <line
            x1={beam.startMm.x - direction.x * reach}
            y1={beam.startMm.y - direction.y * reach}
            x2={beam.endMm.x + direction.x * reach}
            y2={beam.endMm.y + direction.y * reach}
            stroke={KIT_BEAM_COLOR}
            strokeWidth={beam.widthMm}
            strokeLinecap="round"
          />
          {beam.holes.map((hole) => (
            <g key={hole.number} data-hole={hole.number} data-used={hole.used || undefined} data-highlight={highlighted.has(hole.number) || undefined}>
              {highlighted.has(hole.number) && (
                <circle cx={hole.xMm} cy={hole.yMm} r={layout.holeDiameterMm / 2 + line * 3} fill="none" stroke={ACTION_COLORS.base} strokeWidth={line * 2} />
              )}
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
