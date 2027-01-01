// Put in the gallery (DESIGN.md, "Gallery"): how the project will move there, a title chosen from words, and who will see it. For a
// project that is in the gallery, the way to it and out of it.
import { useEffect, useMemo, useRef, useState } from 'react';
import { Copy, Trash2 } from 'lucide-react';
import { useModalDialog } from '../../hooks/useModalDialog';
import { findWork, putWork, SITE, takeDownWork } from '../../runtime/gallery/gallery';
import { GALLERY_DOES, GALLERY_WHO, galleryTitle, galleryUrl, type GalleryState, type OwnGalleryWork } from '../../shared/galleryProtocol';
import type { AppStage, ProjectState } from '../../types';
import { buildFix } from '../../utils/buildReady';
import { mechanismsInUse } from '../../utils/characterOnMechanism';
import { suggestedTitle } from '../../utils/galleryCopy';
import { holdsPicture } from '../../utils/holdsPicture';
import { movingPicture } from '../../utils/movingPicture';
import { isPathFirst } from '../../utils/pathTargets';
import { PictureView } from './PictureView';
import './gallery.css';

export { openGalleryCopy } from '../../runtime/gallery/gallery';

const WHERE: Record<GalleryState, string> = {
  shown: 'It is in the gallery.',
  waiting: 'Your teacher sees it first. Then it is in the gallery.',
  reported: 'Somebody reported it. It is hidden until we have looked at it.',
};

/** Why it cannot go in, and the step that helps. */
const whatStops = (project: ProjectState): { text: string; stage: AppStage; way: string } | undefined => {
  if (holdsPicture(project)) return { text: "Pictures from a file can't go in the gallery. Draw it instead.", stage: 'character', way: 'Open Character' };
  if (!mechanismsInUse(project).length) return { text: 'Fix: Add a mechanism.', stage: 'foundry', way: 'Open Foundry' };
  const fix = buildFix(project);
  if (fix !== undefined && isPathFirst(fix)) return { text: fix, stage: 'path', way: 'Open Path' };
  if (fix !== undefined) return { text: `Fix: ${fix}`, stage: 'blueprint', way: 'Open Blueprint' };
  // A guide, or a copy of somebody's work, as it was opened: the gallery has it already. Every edit counts `revision` up.
  return project.revision ? undefined : { text: 'Change something first, to make it your own.', stage: 'character', way: 'Open Character' };
};

const Choice = ({ label, words, value, onChange }: { label: string; words: readonly string[]; value: string; onChange: (word: string) => void }) =>
  <label className="gallery-choice">
    <span>{label}</span>
    <select value={value} onChange={event => onChange(event.target.value)}>{words.map(word => <option key={word}>{word}</option>)}</select>
  </label>;

export const GalleryDialog = ({ project, classProjectId, goStage, onClose }: {
  project: ProjectState; classProjectId?: string; goStage: (stage: AppStage) => void; onClose: () => void;
}) => {
  const box = useRef<HTMLElement>(null);
  useModalDialog(true, box, onClose);
  const [title, setTitle] = useState(() => suggestedTitle(project));
  /** undefined until the gallery has answered. */
  const [work, setWork] = useState<OwnGalleryWork | null>();
  const [classAllows, setClassAllows] = useState<boolean>();
  const [busy, setBusy] = useState(true);
  const [said, setSaid] = useState('');
  const picture = useMemo(() => movingPicture(project), [project]);
  const stop = useMemo(() => whatStops(project), [project]);

  /** One request at a time, and why it failed. */
  const ask = async (request: () => Promise<void>) => {
    setBusy(true);
    setSaid('');
    await request().catch(error => setSaid((error as Error).message));
    setBusy(false);
  };
  const look = () => ask(async () => {
    const found = await findWork(project, classProjectId);
    setClassAllows(found.classAllows);
    setWork(found.work ?? null);
    if (found.gone) setSaid('It is not in the gallery.');
  });
  useEffect(() => { void look(); }, []);

  const name = work ? galleryTitle(work) : galleryTitle(title);
  const link = work ? galleryUrl(SITE, work.id) : '';
  const copyLink = () => navigator.clipboard.writeText(link).then(() => setSaid('Link copied.'), () => setSaid(`Copy this link: ${link}`));

  const actions = work ? <>
    <p>{WHERE[work.state]}</p>
    <div className="gallery-actions">
      {work.state === 'shown' && <>
        <a className="btn-primary" href={link} target="_blank" rel="noopener" data-testid="gallery-see">See it in the gallery</a>
        <button type="button" className="btn-secondary" onClick={() => void copyLink()}><Copy size={16} aria-hidden="true" /> Copy link</button>
      </>}
      <button type="button" className="btn-secondary" data-testid="gallery-take-down" disabled={busy}
        onClick={() => void ask(async () => { await takeDownWork(work.id); setWork(null); setSaid('It is no longer in the gallery.'); })}><Trash2 size={16} aria-hidden="true" /> Take it down</button>
    </div>
  </> : classAllows === false ? <p>Your class does not put work in the gallery.</p> : stop ? <>
    <p>{stop.text}</p>
    <div className="gallery-actions"><button type="button" className="btn-primary" data-testid="gallery-fix" onClick={() => { onClose(); goStage(stop.stage); }}>{stop.way}</button></div>
  </> : <>
    <Choice label="Who is it?" words={GALLERY_WHO} value={title.who} onChange={who => setTitle({ ...title, who })} />
    <Choice label="What does it do?" words={GALLERY_DOES} value={title.does} onChange={does => setTitle({ ...title, does })} />
    <p>{classAllows ? 'Your teacher sees it first, then anyone.' : 'Anyone can see it and make a copy.'} Leave out names.</p>
    <div className="gallery-actions">
      {work === undefined && !busy ? <button type="button" className="btn-primary" onClick={() => void look()}>Try again</button>
        : <button type="button" className="btn-primary" data-testid="gallery-put" disabled={busy || work === undefined}
          onClick={() => void ask(async () => setWork(await putWork(project, title, classProjectId)))}>Put in the gallery</button>}
    </div>
  </>;

  return <div className="modal-backdrop" onMouseDown={event => { if (event.target === event.currentTarget) onClose(); }}>
    <section ref={box} role="dialog" aria-modal="true" aria-labelledby="gallery-title" tabIndex={-1} className="modal-sheet gallery-dialog" data-testid="gallery-dialog">
      <div className="flex items-start justify-between gap-4">
        <h3 id="gallery-title" tabIndex={-1} data-autofocus>{stop && !work ? 'Put in the gallery' : name}</h3>
        <button type="button" className="btn-secondary" onClick={onClose}>Close</button>
      </div>
      <div className="gallery-body">
        <PictureView picture={picture} name={name} />
        <div className="gallery-form">
          {actions}
          <p role="status">{said}</p>
        </div>
      </div>
    </section>
  </div>;
};
