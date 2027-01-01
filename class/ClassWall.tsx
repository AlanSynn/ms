// The class wall (docs/class-space.md, "Teacher page"): one screen for the projector on which what each group saved last moves,
// with the name of the group. The pictures are made here, from the saved versions, and the wall looks for newer ones.
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { PictureView } from '../components/gallery/PictureView';
import type { MovingPicture } from '../shared/movingPicture';
import type { ClassDetailResponse } from '../shared/classProtocol';
import { movingPicture } from '../utils/movingPicture';
import { errorText } from './format';
import { versionProject } from './projectFiles';
import type { PageTools } from './ui';
import { player, PlayButton } from './WorkCards';

const LOOK_MS = 30_000;
const GAP = 16;
const NAME = 44;

type Tile = { group: string; name: string; projectId: string; versionId: string };
/** What each group saved last. */
const tilesOf = ({ groups }: ClassDetailResponse): Tile[] => groups.flatMap(({ id, name, projects }) => {
  const [last] = projects.filter(project => project.head).sort((a, b) => b.head!.savedAt - a.head!.savedAt);
  return last ? [{ group: id, name, projectId: last.id, versionId: last.head!.versionId }] : [];
});

/** The largest squares that show all of them on one screen. */
const layoutFor = (count: number, width: number, height: number) => {
  let best = { columns: 1, side: 0 };
  for (let columns = 1; columns <= count; columns += 1) {
    const rows = Math.ceil(count / columns);
    const side = Math.floor(Math.min((width - GAP * (columns - 1)) / columns, (height - GAP * (rows - 1)) / rows - NAME));
    if (side > best.side) best = { columns, side };
  }
  return best;
};

export const ClassWall = ({ classId, tools }: { classId: string; tools: PageTools }) => {
  const { api, onError } = tools;
  const [title, setTitle] = useState('');
  const [tiles, setTiles] = useState<Tile[]>();
  /** By version, which never changes. */
  const [pictures, setPictures] = useState<Record<string, MovingPicture>>({});
  const [failure, setFailure] = useState('');
  const grid = useRef<HTMLUListElement>(null);
  const [space, setSpace] = useState({ width: 0, height: 0 });

  useEffect(() => {
    const made = new Set<string>();
    let open = true;
    let timer = 0;
    const look = async () => {
      try {
        const detail = await api.classDetail(classId);
        if (!open) return;
        const now = tilesOf(detail);
        setTitle(detail.class.name);
        setTiles(now);
        setFailure('');
        for (const { projectId, versionId } of now) {
          if (made.has(versionId)) continue;
          const picture = movingPicture(await versionProject(api, projectId, versionId));
          if (!open) return;
          made.add(versionId);
          setPictures(before => ({ ...before, [versionId]: picture }));
        }
      } catch (error) {
        if (!open) return;
        onError(error);
        setFailure(errorText(error));
      }
    };
    const again = async () => {
      if (document.visibilityState === 'visible') await look();
      if (open) timer = window.setTimeout(again, LOOK_MS);
    };
    void again();
    return () => { open = false; window.clearTimeout(timer); };
  }, [api, classId, onError]);

  useLayoutEffect(() => {
    const watcher = new ResizeObserver(([{ contentRect: { width, height } }]) => setSpace({ width, height }));
    watcher.observe(grid.current!);
    return () => watcher.disconnect();
  }, []);
  const { columns, side } = layoutFor(tiles?.length ?? 0, space.width, space.height);

  return <section className="wall" aria-labelledby="wall-title" data-testid="class-wall">
    <div className="wall-head">
      <h1 id="wall-title">{title}</h1>
      <PlayButton />
      {document.fullscreenEnabled && <button type="button" className="button" onClick={() => void document.documentElement.requestFullscreen()}>Full screen</button>}
      <a className="button" href={`#class=${classId}`} onClick={() => { if (document.fullscreenElement) void document.exitFullscreen(); }}>Close</a>
    </div>
    <p className="action-line" role="status" data-tone={failure ? 'error' : undefined}>{failure || (tiles ? tiles.length ? '' : 'No group has saved a project yet.' : 'Loading…')}</p>
    <ul ref={grid} className="wall-grid" style={{ gridTemplateColumns: `repeat(${columns}, ${side}px)` }}>
      {tiles?.map(({ group, name, versionId }, index) => {
        // Until the newer version is here, the place stays empty.
        const picture = pictures[versionId];
        return <li key={group} data-testid="wall-tile">
          {picture ? <PictureView picture={picture} name={name} player={player} start={index * 0.37} /> : <div className="work-empty" />}
          <strong>{name}</strong>
        </li>;
      })}
    </ul>
  </section>;
};
