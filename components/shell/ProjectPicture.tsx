import { useMemo } from 'react';
import type { BodyPartLayer, Point, ProjectState } from '../../types';
import { sceneObjectOutline } from '../../utils/artworkTargets';
import { pathFromPoints, SCENE_PX_PER_MM, sceneToSvg } from '../../utils/coordinates';
import { fabricablePartOutlinePoints, partLandmarkLocalPoints, partOutlinePathD } from '../../utils/partGeometry';
import { ACTION_COLORS, HINGE_COLORS, PATH_COLORS, SCENE_BACKGROUND } from '../../utils/sceneColors';

export type PictureCode = typeof import('../../utils/mechanismPicture');

const sceneDistance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);

const transformPartLocalToScene = (part: Pick<BodyPartLayer, 'transform'>, point: Point): Point => {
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

/** A project as a small picture: its character, its objects and its path, and with `draw` also the mechanism and what is drawn. */
export const ProjectPicture = ({ lessonId, project, draw }: {
    lessonId: string;
    project: ProjectState | null;
    draw?: PictureCode;
}) => {
    const mechanism = useMemo(() => project && draw ? draw.mechanismPicture(project) : [], [draw, project]);
    /** What is drawn on a piece, inside its outline. */
    const drawing = (owner: BodyPartLayer, outline: string) => owner.artwork && draw && <g transform={`scale(${owner.transform.scale})`} strokeLinecap="round" strokeLinejoin="round">
        <clipPath id={`${lessonId}-${owner.id}`}><path d={outline} /></clipPath>
        <g clipPath={`url(#${lessonId}-${owner.id})`}>{draw.drawingPicture(owner).map(({ id, ...stroke }) => <path key={id} {...stroke} />)}</g>
    </g>;
    const selectedPath = project?.selectedPathId ? project.paths[project.selectedPathId] : Object.values(project?.paths ?? {})[0];
    const generatedPath = !selectedPath ? project?.mechanisms.find(mechanism => mechanism.generatedPath?.length)?.generatedPath : undefined;
    const tracePoints = selectedPath?.points?.length ? selectedPath.points : generatedPath;
    const svgPoints: Point[] = tracePoints?.map(sceneToSvg) ?? [];
    const highlightedPartIds = new Set(
        [selectedPath?.partId, project?.selectedPartId]
            .filter((id): id is string => Boolean(id))
    );
    const parts = (project?.partOrder ?? []).map(id => project!.parts[id]).filter(part => part?.visible).map(part => {
        const landmarks = partLandmarkLocalPoints(part, project!.skeleton);
        svgPoints.push(...fabricablePartOutlinePoints(part, landmarks).map(point => sceneToSvg(transformPartLocalToScene(part, point))));
        return { part, landmarks, outlineD: partOutlinePathD(part, landmarks, { scale: part.transform.scale, flipY: true }) };
    });
    const objects = (project?.sceneObjectOrder ?? []).map(id => project!.sceneObjects[id]).filter(object => object?.visible).map(object => {
        const outline = sceneObjectOutline(object).map(point => sceneToSvg(transformPartLocalToScene(object, point)));
        svgPoints.push(...outline);
        return { object, points: outline.map(({ x, y }) => `${x},${y}`).join(' ') };
    });
    mechanism.forEach(({ outlineMm }) => svgPoints.push(...outlineMm.map(({ x, y }) => sceneToSvg({ x: x * SCENE_PX_PER_MM, y: y * SCENE_PX_PER_MM }))));
    const board = sceneToSvg({ x: 0, y: 0 });
    const box = previewViewBox(svgPoints);
    /** An unpainted figure stays pale behind its path. */
    const painted = parts.some(({ part }) => part.artwork);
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
                    return <g key={part.id} transform={`translate(${origin.x} ${origin.y}) rotate(${-part.transform.rotation})`} opacity={highlighted || painted ? 0.98 : 0.58}>
                        <path d={outlineD} fill={part.fillColor} stroke={highlighted ? ACTION_COLORS.base : '#475569'} strokeWidth={highlighted ? 3.6 : 1.35} />
                        {drawing(part, partOutlinePathD(part, landmarks, { flipY: true }))}
                        {part.artwork && <path d={outlineD} fill="none" stroke={highlighted ? ACTION_COLORS.base : '#475569'} strokeWidth={highlighted ? 3.6 : 1.35} />}
                        {highlighted && landmarks.slice(0, 3).map((point, index) => <circle key={`${part.id}-pin-${index}`} cx={point.x * part.transform.scale} cy={-point.y * part.transform.scale} r={5.2} fill={HINGE_COLORS.core} stroke={HINGE_COLORS.ring} strokeWidth="2" />)}
                    </g>;
                })}
            </g>
            <g transform={`translate(${board.x} ${board.y}) scale(${SCENE_PX_PER_MM})`} stroke="#334155" fillRule="evenodd">
                {mechanism.map(({ id, d, fill }) => <path key={id} data-part={id} d={d} fill={fill} vectorEffect="non-scaling-stroke" />)}
            </g>
            {objects.map(({ object, points }) => <polygon key={object.id} points={points} fill={object.fillColor} stroke={ACTION_COLORS.base} strokeWidth="3.6" strokeLinejoin="round" />)}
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
