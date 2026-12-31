import type { MechanismConfig, PhysicalKitSettings } from "../../types";
import { SCENE_PX_PER_MM } from "../../utils/coordinates";
import { mechanismParts, PART_COLORS, partPathD, partsFromBack, placeParts, type MechanismPart } from "../../utils/mechanismParts";
import type { MechanismPreviewSimulation } from "../../utils/mechanismPreview";
import { PATH_COLORS } from "../../utils/sceneColors";

/**
 * A mechanism from the front, with the parts that the 3D view shows: the same outlines, holes and colors, at one scale.
 * It goes into an `svg` that has the coordinates of the simulation. A dot marks what it moves, where `output` is given.
 */
export const MechanismDrawing = ({
  mechanism,
  kit,
  simulation,
  colorOf = ({ kind }) => PART_COLORS[kind],
  opacityOf,
  testId,
}: {
  mechanism: MechanismConfig;
  kit: PhysicalKitSettings;
  simulation: Pick<MechanismPreviewSimulation, "state" | "scale" | "driveAngleRad"> & { output?: MechanismPreviewSimulation["output"] };
  colorOf?: (part: MechanismPart) => string;
  opacityOf?: (part: MechanismPart) => number | undefined;
  testId?: string;
}) => {
  // A spacer is smaller than the parts around it, so nobody sees it from the front.
  const parts = partsFromBack(mechanismParts(mechanism, kit)).filter(({ kind }) => kind !== "spacer");
  const places = placeParts(parts, mechanism, simulation);
  const pxPerMm = SCENE_PX_PER_MM * simulation.scale;
  return (
    <g data-testid={testId} data-mechanism-type={mechanism.type}>
      {parts.map((part, index) => {
        const { x, y, angle, stretch } = places[index];
        return (
          <g
            key={part.id}
            data-part={part.id}
            opacity={opacityOf?.(part)}
            transform={`translate(${x} ${y}) rotate(${(-angle * 180) / Math.PI})`}
          >
            <path
              d={partPathD(part)}
              transform={`scale(${pxPerMm * stretch} ${pxPerMm})`}
              fill={colorOf(part)}
              fillRule="evenodd"
              stroke="#334155"
              vectorEffect="non-scaling-stroke"
            />
          </g>
        );
      })}
      {simulation.output && (
        <g data-part="dot" transform={`translate(${simulation.output.x} ${simulation.output.y})`}>
          <circle r="4" fill={PATH_COLORS.core} stroke={PATH_COLORS.casing} strokeWidth="1.5" />
        </g>
      )}
    </g>
  );
};
