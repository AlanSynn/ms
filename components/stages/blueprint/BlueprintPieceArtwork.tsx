import { useEffect, useId, useMemo, useState } from 'react';
import type { BodyPartLayer, ProjectState, SceneObject, Transform } from '../../../types';
import type { BuildPlanCharacterPartV1, BuildPlanMechanismV1, BuildPlanObjectPartV1, BuildPlanV1 } from '../../../utils/buildPlan';
import { printedPinHoles } from '../../../utils/buildPlanCharacter';
import { artworkForOwner, ownerLocalToScene, sceneToOwnerLocal } from '../../../utils/artwork';
import { partOutlineBounds } from '../../../utils/partGeometry';
import { SCENE_PX_PER_MM } from '../../../utils/coordinates';
import { ahead } from '../../../runtime/onDemand';

const artworkRaster = ahead(() => import('../../../runtime/artwork/artworkRaster'));

type Piece = BuildPlanCharacterPartV1 | BuildPlanObjectPartV1;
/** Its id in the project. */
export const pieceIdOf = (piece: Piece) => 'sourcePartId' in piece ? piece.sourcePartId : piece.sourceSceneObjectId;

const heldAt = (mechanism: BuildPlanMechanismV1 | undefined, piece: Piece) => mechanism?.moves.find(({ id }) => id === pieceIdOf(piece))?.localToScene;
/** The outline of a piece where this mechanism holds it, or else where it lies. */
export const heldOutline = (piece: Piece, mechanism?: BuildPlanMechanismV1) => {
    const held = heldAt(mechanism, piece);
    return held ? piece.outline.map(point => ownerLocalToScene(sceneToOwnerLocal(point, piece.localToScene), held)) : piece.outline;
};

const BlueprintPieceArtwork = ({ piece, held, owner, buildPlan, holeDiameterMm }: {
    piece: Piece;
    /** Where a mechanism holds it. */
    held?: Transform;
    owner: BodyPartLayer | SceneObject;
    buildPlan: BuildPlanV1;
    holeDiameterMm: number;
}) => {
    const localOutline = useMemo(() => piece.outline.map(point => sceneToOwnerLocal(point, piece.localToScene)), [piece]);
    const bounds = useMemo(() => partOutlineBounds(localOutline), [localOutline]);
    const holes = useMemo(() => ('sourcePartId' in piece ? printedPinHoles(buildPlan, piece.sourcePartId) : piece.holes).map(hole => ({
        center: sceneToOwnerLocal(hole, piece.localToScene),
        radius: holeDiameterMm * SCENE_PX_PER_MM / (2 * Math.abs(piece.localToScene.scale)),
    })), [buildPlan, piece, holeDiameterMm]);
    const { sourceImage, operations } = useMemo(() => artworkForOwner(owner), [owner]);
    // Without paint the browser shows the original picture by itself, at any size. Only paint has to be composed.
    const original = operations.length === 0 && owner.textureUrl?.startsWith('data:image/') ? sourceImage : undefined;
    const composed = operations.length > 0 || (sourceImage !== undefined && !original);
    const clipId = useId();
    const [render, setRender] = useState<{ owner: typeof owner; source?: string; failed?: boolean }>();
    useEffect(() => {
        if (!composed) return;
        const controller = new AbortController();
        void (async () => {
            const { rasterizeOwnerArtwork, artworkCanvasPng, disposeArtworkCanvas } = await artworkRaster();
            if (controller.signal.aborted) return;
            // This is an editing/inspection derivative. Export separately replays at 300 ppi.
            const scale = Math.min(3, 1024 / Math.max(bounds.width, bounds.height));
            const canvas = await rasterizeOwnerArtwork({
                owner,
                targetFrame: { x: bounds.minX, y: bounds.minY, width: bounds.width, height: bounds.height },
                clip: { kind: 'contour', points: localOutline, holes },
                resolution: { width: Math.max(1, Math.ceil(bounds.width * scale)), height: Math.max(1, Math.ceil(bounds.height * scale)) },
                signal: controller.signal,
            });
            try {
                const source = await artworkCanvasPng(canvas);
                if (!controller.signal.aborted) setRender({ owner, source });
            } finally { disposeArtworkCanvas(canvas); }
        })().catch(() => {
            if (!controller.signal.aborted) setRender({ owner, failed: true });
        });
        return () => controller.abort();
    }, [owner, composed, bounds, localOutline, holes]);
    const current = render?.owner === owner ? render : undefined;
    const transform = held ?? piece.localToScene;
    const points = localOutline.map(point => `${point.x},${-point.y}`).join(' ');
    return <g
        data-blueprint-artwork-owner={piece.artwork.ownerId}
        data-blueprint-artwork-revision={piece.artwork.revision}
        data-blueprint-artwork-status={current?.failed ? 'failed' : !composed || current?.source ? 'current' : 'pending'}
        transform={`translate(${transform.x / SCENE_PX_PER_MM} ${-transform.y / SCENE_PX_PER_MM}) rotate(${-transform.rotation}) scale(${transform.scale / SCENE_PX_PER_MM})`}
    >
        <polygon points={points} fill={owner.fillColor} />
        {original && !current?.failed && <>
            <clipPath id={clipId}><polygon points={points} /></clipPath>
            <image href={owner.textureUrl} x={original.frame.x} y={-original.frame.y - original.frame.height} width={original.frame.width} height={original.frame.height}
                preserveAspectRatio="none" clipPath={`url(#${clipId})`} onError={() => setRender({ owner, failed: true })} />
        </>}
        {current?.source && <image href={current.source} x={bounds.minX} y={-bounds.maxY} width={bounds.width} height={bounds.height} />}
        <polygon points={points} className="blueprint-character-outline" style={{ fill: 'none' }} />
        {holes.map((hole, index) => <circle key={index} cx={hole.center.x} cy={-hole.center.y} r={hole.radius} fill="white" stroke="#172033" strokeWidth={0.8} data-blueprint-piece-hole={index} />)}
        {current?.failed && <text x={bounds.minX} y={-bounds.minY + 8} fontSize={6} fill="#b91c1c">Reload artwork</text>}
    </g>;
};

/**
 * Every piece of a build with its paint, where it lies on the board, in millimetres of the design, the one in front last.
 * What the drawn mechanism moves is where that mechanism holds it.
 */
export const BlueprintPieces = ({ buildPlan, project, mechanism, holeDiameterMm }: {
    buildPlan: BuildPlanV1;
    project: ProjectState;
    mechanism?: BuildPlanMechanismV1;
    holeDiameterMm: number;
}) => [
    ...buildPlan.character.parts.map(piece => ({ piece, owner: project.parts[piece.sourcePartId] })),
    ...buildPlan.objects.parts.map(piece => ({ piece, owner: project.sceneObjects[piece.sourceSceneObjectId] })),
].sort((a, b) => a.piece.level - b.piece.level).map(({ piece, owner }) => owner && <BlueprintPieceArtwork key={piece.ref} piece={piece} held={heldAt(mechanism, piece)} owner={owner} buildPlan={buildPlan} holeDiameterMm={holeDiameterMm} />);
