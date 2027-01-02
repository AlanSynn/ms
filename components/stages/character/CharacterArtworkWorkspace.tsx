import { useEffect, useMemo, useRef, useState } from 'react';
import type { BodyPartLayer, Point, ProjectAction, ProjectState, SceneObject } from '../../../types';
import type { AppCommandHandlerMap } from '../../../utils/appCommands';
import { artworkForOwner, assertArtworkEditWithinProjectLimits } from '../../../utils/artwork';
import { sceneObjectOutline } from '../../../utils/artworkTargets';
import { characterFabricationHoles } from '../../../utils/characterFabricationHoles';
import { outlineWithPinTabs } from '../../../utils/characterPieceOutline';
import { redrawn } from '../../../utils/drawnOutline';
import { heldObjects } from '../../../utils/objectOnMechanism';
import { fabricablePartOutlinePoints, partLandmarkLocalPoints } from '../../../utils/partGeometry';
import { rectangleOutline } from '../../../utils/shapeEditing';
import { PaintWorkspace } from './PaintWorkspace';
import { ShapeEditor } from './ShapeEditor';

/** Draft props use this same editor, with a local history until Add object. */
export const CharacterArtworkWorkspace = ({ project, sourceOwner, kind, draft = false, dispatch, commandHandlers, onClose }: {
  project: ProjectState;
  sourceOwner: BodyPartLayer | SceneObject;
  kind: 'part' | 'object';
  draft?: boolean;
  dispatch: (action: ProjectAction) => void;
  commandHandlers: AppCommandHandlerMap;
  onClose: () => void;
}) => {
  const [history, setHistory] = useState({ past: [] as SceneObject[], current: sourceOwner as SceneObject, future: [] as SceneObject[] });
  const [shaping, setShaping] = useState(false);
  const owner = draft ? history.current : sourceOwner;
  const holes = useMemo(() => (kind === 'part' ? characterFabricationHoles(project).get(owner.id) : heldObjects(project).get(owner.id)?.holes) ?? [], [project, kind, owner.id]);
  const outline = useMemo(() => kind === 'part'
    ? fabricablePartOutlinePoints(owner as BodyPartLayer, partLandmarkLocalPoints(owner as BodyPartLayer, project.skeleton))
    : sceneObjectOutline(owner as SceneObject), [owner, kind, project.skeleton]);
  // Paint goes on the whole piece, tabs included. Change shape edits only the student's own outline.
  const piece = useMemo(() => outlineWithPinTabs(outline, holes), [outline, holes]);
  /** Its cut line follows the drawing, which has the whole sheet for itself. */
  const follows = owner.contourSource === 'drawn';
  const update = (updates: Partial<BodyPartLayer & SceneObject>) => {
    if (draft) setHistory(current => ({ past: [...current.past, current.current], current: { ...current.current, ...updates }, future: [] }));
    else if (kind === 'part') dispatch({ type: 'update_part', partId: owner.id, updates });
    else dispatch({ type: 'update_scene_object', objectId: owner.id, updates });
  };
  const undo = () => {
    if (!draft) { commandHandlers['edit.undo'](); return; }
    setHistory(current => current.past.length ? { past: current.past.slice(0, -1), current: current.past[current.past.length - 1], future: [current.current, ...current.future] } : current);
  };
  const redo = () => {
    if (!draft) { commandHandlers['edit.redo'](); return; }
    setHistory(current => current.future.length ? { past: [...current.past, current.current], current: current.future[0], future: current.future.slice(1) } : current);
  };
  const finished = (object: SceneObject): SceneObject => ({ ...object, name: object.name.trim() || 'My object' });
  // A drawing is work before Add object is pressed: leaving the step adds it, and closing the page asks first.
  const settled = useRef(false);
  const unsaved = useRef<{ object: SceneObject; projectId: string } | undefined>(undefined);
  unsaved.current = draft && history.past.length ? { object: finished(history.current), projectId: project.metadata.id } : undefined;
  const add = useRef(dispatch);
  add.current = dispatch;
  useEffect(() => {
    const ask = (event: BeforeUnloadEvent) => { if (unsaved.current) event.preventDefault(); };
    window.addEventListener('beforeunload', ask);
    return () => {
      window.removeEventListener('beforeunload', ask);
      if (unsaved.current && !settled.current) add.current({ type: 'upsert_scene_object', ...unsaved.current });
    };
  }, []);
  const close = () => {
    settled.current = true;
    onClose();
  };
  const commitShape = (points: Point[]) => {
    update({ contourPoints: points, contourSource: 'user', artwork: artworkForOwner(owner) });
    setShaping(false);
  };
  return <>
    <PaintWorkspace owner={owner} outline={piece} holes={holes} sheet={follows ? rectangleOutline(artworkForOwner(owner).frame) : undefined}
      onArtwork={(artwork, expectedRevision) => {
        if (artworkForOwner(owner).revision !== expectedRevision) return;
        assertArtworkEditWithinProjectLimits(project, kind, owner.id, artwork);
        update(follows ? redrawn(owner as SceneObject, artwork) : { artwork });
      }}
      onBaseColor={fillColor => update({ fillColor })} onUndo={undo} onRedo={redo}
      onChangeShape={() => setShaping(true)}
      onCancel={draft ? close : undefined}
      onNameChange={draft ? name => update({ name }) : undefined}
      onDone={() => {
        if (draft) {
          assertArtworkEditWithinProjectLimits(project, 'object', owner.id, artworkForOwner(owner));
          dispatch({ type: 'upsert_scene_object', object: finished(owner as SceneObject) });
        }
        close();
      }} />
    {shaping && <ShapeEditor key={owner.id} owner={owner} outline={outline} holes={holes} onCommit={commitShape} onClose={() => setShaping(false)} />}
  </>;
};
