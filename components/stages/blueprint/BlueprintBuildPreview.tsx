import { useLayoutEffect, useState } from 'react';
import type { BuildPlanMechanismV1, BuildPlanV1 } from '../../../utils/buildPlan';
import type { ProjectState } from '../../../types';
import { buildPlanPreviewFrame } from '../../../utils/buildPlanPreviewFrame';
import { mechanismTypeLabel } from '../../../utils/fabricationRecipes';
import { BlueprintPieceArtwork } from './BlueprintPieceArtwork';

const pointList = (points: Array<{ x: number; y: number }>) =>
  points.map(point => `${point.x},${-point.y}`).join(' ');

/** Pivot letters stay at least this many screen pixels tall however small the drawing is shown. */
const MIN_LABEL_PX = 13;
const BASE_LABEL_MM = 7;

/** Screen pixels per drawing millimetre for an SVG drawn with preserveAspectRatio "meet". */
const useSvgPixelsPerUnit = (frameWidth: number, frameHeight: number) => {
  const [svg, setSvg] = useState<SVGSVGElement | null>(null);
  const [pixelsPerUnit, setPixelsPerUnit] = useState(1);
  useLayoutEffect(() => {
    if (!svg) return;
    const measure = () => {
      const { width, height } = svg.getBoundingClientRect();
      if (width > 0 && height > 0) setPixelsPerUnit(Math.min(width / frameWidth, height / frameHeight));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(svg);
    return () => observer.disconnect();
  }, [svg, frameWidth, frameHeight]);
  return [setSvg, pixelsPerUnit] as const;
};

export const BlueprintBuildPreview = ({
  buildPlan,
  project,
  selectedMechanism,
  onSelectMechanism,
}: {
  buildPlan: BuildPlanV1;
  project: ProjectState;
  selectedMechanism?: BuildPlanMechanismV1;
  onSelectMechanism: (mechanismId: string) => void;
}) => {
  const mechanism = selectedMechanism ?? buildPlan.mechanisms[0];
  const frame = buildPlanPreviewFrame(buildPlan, mechanism);
  const [svgRef, pixelsPerUnit] = useSvgPixelsPerUnit(frame.width, frame.height);
  if (!mechanism && !buildPlan.character.parts.length && !buildPlan.objects.parts.length) return <div className="blueprint-empty-state">Draw a piece.</div>;
  const boardSize = buildPlan.profile.boardCells * buildPlan.profile.gridPitchMm;
  const half = boardSize / 2;
  const labelMm = Math.max(BASE_LABEL_MM, MIN_LABEL_PX / pixelsPerUnit);
  const motions = buildPlan.motions.filter(motion => !mechanism || motion.mechanismRefs.includes(mechanism.ref));
  // The build-plan label carries the internal mechanism id for exports; students see the mechanism name.
  const drawingName = mechanism ? mechanismTypeLabel(mechanism.recipe.type) : 'Painted pieces';
  return (
    <div
      className="blueprint-build-preview"
      data-testid="blueprint-build-preview"
      data-build-plan-digest={buildPlan.sourceDigest}
      data-build-geometry-signature={mechanism?.geometry.signature}
      data-build-artwork-digest={buildPlan.artworkSourceDigest}
    >
      <div className="blueprint-sheet-bar">
        <span>{drawingName}</span>
        <span>{mechanism ? '12 x 12 in / 100% physical model' : 'Front side / 100% print scale'}</span>
      </div>
      <svg
        ref={svgRef}
        viewBox={`${frame.x} ${frame.y} ${frame.width} ${frame.height}`}
        role="img"
        aria-label={`${drawingName} build drawing`}
        preserveAspectRatio="xMidYMid meet"
      >
        <defs>
          <pattern id="blueprint-minor-grid" width="10" height="10" patternUnits="userSpaceOnUse">
            <path d="M 10 0 L 0 0 0 10" fill="none" stroke="currentColor" strokeWidth="0.18" />
          </pattern>
        </defs>
        <rect x={-half} y={-half} width={boardSize} height={boardSize} className="blueprint-board-fill" />
        <rect x={-half} y={-half} width={boardSize} height={boardSize} className="blueprint-grid-fill" />
        {Array.from({ length: buildPlan.profile.boardCells }, (_, column) =>
          Array.from({ length: buildPlan.profile.boardCells }, (_, row) => {
            const x = (column - (buildPlan.profile.boardCells - 1) / 2) * buildPlan.profile.gridPitchMm;
            const y = -((buildPlan.profile.boardCells - 1) / 2 - row) * buildPlan.profile.gridPitchMm;
            return <circle key={`${column}-${row}`} cx={x} cy={y} r={buildPlan.profile.holeDiameterMm / 2} className="blueprint-board-hole" />;
          }),
        )}
        {buildPlan.character.parts.map(part => project.parts[part.sourcePartId] && <BlueprintPieceArtwork key={part.ref} piece={part} owner={project.parts[part.sourcePartId]} character={buildPlan.character} holeDiameterMm={buildPlan.profile.holeDiameterMm} />)}
        {buildPlan.objects.parts.map(part => project.sceneObjects[part.sourceSceneObjectId] && <BlueprintPieceArtwork key={part.ref} piece={part} owner={project.sceneObjects[part.sourceSceneObjectId]} character={buildPlan.character} holeDiameterMm={buildPlan.profile.holeDiameterMm} />)}
        {motions.map(motion => <polyline key={motion.ref} points={pointList(motion.pointsMm)} className="blueprint-motion-line" />)}
        {mechanism?.geometry.outlines.map(outline => (
          <polygon key={outline.id} points={pointList(outline.pointsMm)} className={`blueprint-physical-outline blueprint-${outline.kind}`} />
        ))}
        {mechanism?.geometry.points.map(point => (
          <g key={point.id} transform={`translate(${point.xMm} ${-point.yMm})`}>
            <circle r={buildPlan.profile.holeDiameterMm / 2} className="blueprint-pivot-hole" />
            <text
              x={labelMm * 4 / BASE_LABEL_MM}
              y={-labelMm * 4 / BASE_LABEL_MM}
              className="blueprint-point-label"
              style={{ fontSize: labelMm, strokeWidth: labelMm * 2 / BASE_LABEL_MM }}
            >
              {point.label}
            </text>
          </g>
        ))}
      </svg>
      {buildPlan.mechanisms.length > 1 && (
        <div className="blueprint-preview-tabs" aria-label="Mechanism drawings">
          {buildPlan.mechanisms.map(item => (
            <button key={item.ref} type="button" aria-pressed={item.ref === mechanism?.ref} onClick={() => onSelectMechanism(item.sourceMechanismId)}>
              {item.recipe.targetPartName ?? item.recipe.targetSceneObjectName ?? item.sourceMechanismId}
            </button>
          ))}
        </div>
      )}
    </div>
  );
};
