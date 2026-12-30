import { useCallback } from 'react';
import type { BuildPlanMechanismV1, BuildPlanV1 } from '../../../utils/buildPlan';
import type { ProjectState } from '../../../types';
import { buildPlanPreviewFrame } from '../../../utils/buildPlanPreviewFrame';
import { blueprintSheetInches } from '../../../utils/fabricationBlueprintPdf';
import { mechanismTypeLabel } from '../../../utils/fabricationRecipes';
import { BlueprintPieceArtwork } from './BlueprintPieceArtwork';

const pointList = (points: Array<{ x: number; y: number }>) =>
  points.map(point => `${point.x},${-point.y}`).join(' ');

/** A circle as part of a path. */
const circlePath = (x: number, y: number, radius: number) =>
  `M${x - radius} ${y}a${radius} ${radius} 0 1 0 ${2 * radius} 0a${radius} ${radius} 0 1 0 ${-2 * radius} 0z`;

/** Pivot letters stay at least this many screen pixels tall however small the drawing is shown. */
const MIN_LABEL_PX = 13;
const BASE_LABEL_MM = 7;

/**
 * Sets the size of the pivot letters for an SVG drawn with preserveAspectRatio "meet". The browser says how large the
 * drawing is once it has laid it out for the screen, so nothing is laid out or rendered twice.
 */
const useReadableLabels = (frameWidth: number, frameHeight: number) => useCallback((svg: SVGSVGElement | null) => {
  if (!svg) return;
  const observer = new ResizeObserver(([{ contentRect: { width, height } }]) => {
    const pixelsPerMm = Math.min(width / frameWidth, height / frameHeight);
    if (pixelsPerMm > 0) svg.style.setProperty('--blueprint-label', `${Math.max(BASE_LABEL_MM, MIN_LABEL_PX / pixelsPerMm)}px`);
  });
  observer.observe(svg);
  return () => observer.disconnect();
}, [frameWidth, frameHeight]);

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
  const svgRef = useReadableLabels(frame.width, frame.height);
  if (!mechanism && !buildPlan.character.parts.length && !buildPlan.objects.parts.length) return <div className="blueprint-empty-state">Draw a piece.</div>;
  const { boardCells, gridPitchMm, holeDiameterMm } = buildPlan.profile;
  const holeAt = (cell: number) => (cell - (boardCells - 1) / 2) * gridPitchMm;
  const cells = Array.from({ length: boardCells }, (_, cell) => cell);
  const boardSize = boardCells * gridPitchMm;
  const sheet = blueprintSheetInches(buildPlan);
  const half = boardSize / 2;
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
        <span>{mechanism ? `${sheet} x ${sheet} in / 100% physical model` : 'Front side / 100% print scale'}</span>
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
        <path
          className="blueprint-board-hole"
          d={cells.flatMap(column => cells.map(row => circlePath(holeAt(column), holeAt(row), holeDiameterMm / 2))).join('')}
        />
        {buildPlan.character.parts.map(part => project.parts[part.sourcePartId] && <BlueprintPieceArtwork key={part.ref} piece={part} owner={project.parts[part.sourcePartId]} character={buildPlan.character} holeDiameterMm={holeDiameterMm} />)}
        {buildPlan.objects.parts.map(part => project.sceneObjects[part.sourceSceneObjectId] && <BlueprintPieceArtwork key={part.ref} piece={part} owner={project.sceneObjects[part.sourceSceneObjectId]} character={buildPlan.character} holeDiameterMm={holeDiameterMm} />)}
        {mechanism?.geometry.outlines.map(outline => (
          <g key={outline.id}>
            <polygon points={pointList(outline.pointsMm)} className={`blueprint-physical-outline blueprint-${outline.kind}`} />
            <path className="blueprint-part-hole" d={outline.holesMm.map(({ x, y }) => circlePath(x, -y, holeDiameterMm / 2)).join('')} />
          </g>
        ))}
        {motions.map(({ ref, closed, pointsMm }) => {
          const Shape = closed ? 'polygon' : 'polyline';
          return <Shape key={ref} points={pointList(pointsMm)} className="blueprint-motion-line" />;
        })}
        {mechanism?.geometry.points.map(point => (
          <g key={point.id} transform={`translate(${point.xMm} ${-point.yMm})`}>
            <circle r={holeDiameterMm / 2} className="blueprint-pivot-hole" />
            <text x={`${4 / BASE_LABEL_MM}em`} y={`${-4 / BASE_LABEL_MM}em`} className="blueprint-point-label">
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
