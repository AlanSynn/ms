// Works of the gallery on the teacher page (docs/class-space.md, Gallery): those of a class that wait for its teacher, the ones
// it has there, and for the one account that keeps the gallery, what others reported and what is new.
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { PictureView } from '../components/gallery/PictureView';
import { createPlayer } from '../runtime/movingPicture';
import { GALLERY_MECHANISMS, GALLERY_REPORTS, galleryTitle, galleryUrl, type ClassGalleryWork, type GalleryWork, type KeeperGalleryWork } from '../shared/galleryProtocol';
import { parsePicture, unpack, withTracks, type MovingPicture } from '../shared/movingPicture';
import type { ClassDetailResponse } from '../shared/classProtocol';
import { errorText, plural } from './format';
import { ActionLine, type PageTools } from './ui';
import { useAction } from './useAction';

/** Moves everything on this page that somebody can see. */
export const player = createPlayer();
export const PlayButton = () => {
  const [playing, setPlaying] = useState(player.playing);
  return <button type="button" className="button" onClick={() => { player.play(!playing); setPlaying(!playing); }}>{playing ? 'Pause' : 'Play'}</button>;
};

const WorkCard = ({ work, tools, index, detail, children }: { work: GalleryWork; tools: PageTools; index: number; detail: string; children: ReactNode }) => {
  const [picture, setPicture] = useState<MovingPicture | string>();
  useEffect(() => {
    let wanted = true;
    tools.api.workPicture(work.id).then(answer => {
      const checked = parsePicture(answer);
      if (wanted) setPicture(checked ? withTracks(checked, unpack) : 'This picture cannot be shown.');
    }, error => { if (wanted) setPicture(errorText(error)); });
    return () => { wanted = false; };
  }, [work.id, tools.api]);
  const title = galleryTitle(work);
  return <li className="work-card" data-testid="teacher-work">
    {typeof picture === 'object' ? <PictureView picture={picture} name={title} player={player} start={index * 0.37} /> : <p className="work-empty">{picture}</p>}
    <strong>{title}</strong>
    <span className="row-meta">{detail}</span>
    <div className="row-actions">{children}</div>
  </li>;
};

type SectionProps = { detail: ClassDetailResponse; tools: PageTools; reload: () => Promise<void> };
const takeDownRequest = (work: GalleryWork, run: () => Promise<void>) => ({
  title: `Take down ${galleryTitle(work)}?`,
  body: <p>It leaves the gallery now. Copies that others made stay with them.</p>,
  action: 'Take down', working: 'Taking down…', danger: true, run,
});

/** At the top of the class while there are any. */
export const WaitingWorks = ({ detail, tools, reload }: SectionProps) => {
  const { busy, message, run } = useAction(tools.onError);
  const works = detail.gallery.filter(({ state }) => state === 'waiting');
  if (!works.length && !message) return null;
  const decide = (work: ClassGalleryWork, put: boolean) => run(work.id, async () => {
    await (put ? tools.api.approveWork(work.id) : tools.api.takeDownWork(work.id));
    await reload();
    return put ? `${galleryTitle(work)} is in the gallery.` : `${galleryTitle(work)} stays out of the gallery.`;
  });
  return <section className="section-block" aria-labelledby="waiting-title" data-testid="teacher-gallery-waiting">
    <div className="section-head"><h2 id="waiting-title">{works.length ? `${plural(works.length, 'work')} for the gallery` : 'Gallery'}</h2>{works.length > 0 && <PlayButton />}</div>
    {works.length > 0 && <p className="meta">Once you put one in, anyone can see it and make a copy. Look for painted names first.</p>}
    <ul className="work-cards">
      {works.map((work, index) => <WorkCard key={work.id} work={work} tools={tools} index={index} detail={work.groupName}>
        <button type="button" className="button" disabled={busy !== null} onClick={() => void decide(work, true)}>Put in the gallery</button>
        <button type="button" className="button quiet" disabled={busy !== null} onClick={() => void decide(work, false)}>Not now</button>
      </WorkCard>)}
    </ul>
    <ActionLine message={message} />
  </section>;
};

/** Whether the class puts works in the gallery, and those that it has there. */
export const ClassGallerySection = ({ detail, tools, reload }: SectionProps) => {
  const { busy, message, run } = useAction(tools.onError);
  const works = detail.gallery.filter(({ state }) => state !== 'waiting');
  const allowed = detail.class.gallery;
  const allow = (gallery: boolean) => run('allow', async () => {
    await tools.api.patchClass(detail.class.id, { gallery });
    await reload();
  });
  const takeDown = (work: ClassGalleryWork) => tools.confirm(takeDownRequest(work, () => run(work.id, async () => {
    await tools.api.takeDownWork(work.id);
    await reload();
    return `${galleryTitle(work)} is no longer in the gallery.`;
  })));
  return <section className="section-block" aria-labelledby="gallery-title" data-testid="teacher-gallery">
    <h2 id="gallery-title">Gallery</h2>
    <label className="toggle-row">
      <span>
        <strong>Groups can put work in the gallery</strong>
        <span className="hint">{allowed ? 'You see each work before anyone else does.' : 'Turned off, no group can put more in. What is in the gallery stays there.'}</span>
      </span>
      <input type="checkbox" checked={allowed} disabled={busy !== null || detail.class.archivedAt !== null} onChange={event => void allow(event.target.checked)} />
    </label>
    {works.length === 0
      ? <p className="empty">This class has no work in the <a href={galleryUrl(tools.siteUrl)}>gallery</a> yet.</p>
      : <ul className="rows">{works.map(work => <li key={work.id} className="row" data-testid="teacher-gallery-work">
        <div className="row-main">
          <strong>{galleryTitle(work)}</strong>
          <span className="row-meta">{work.groupName}. {work.state === 'reported' ? 'Somebody reported it. It is hidden until we have looked at it.' : `In the gallery${work.copies ? `, copied ${work.copies === 1 ? 'once' : `${work.copies} times`}` : ''}.`}</span>
        </div>
        <div className="row-actions">
          {work.state === 'shown' && <a className="button" href={galleryUrl(tools.siteUrl, work.id)} target="_blank" rel="noopener">See it</a>}
          <button type="button" className="button danger-text" disabled={busy !== null} onClick={() => takeDown(work)}>Take down</button>
        </div>
      </li>)}</ul>}
    <ActionLine message={message} />
  </section>;
};

/** Only for the account that keeps the gallery. The Worker checks it again. */
export const KeeperSection = ({ tools }: { tools: PageTools }) => {
  const { busy, message, run } = useAction(tools.onError);
  const [reported, setReported] = useState<KeeperGalleryWork[]>();
  const [newest, setNewest] = useState<KeeperGalleryWork[]>([]);
  const [more, setMore] = useState<string>();
  const load = useCallback((after?: string) => run('load', async () => {
    const answer = await tools.api.keeperGallery(after);
    setReported(answer.reported);
    setNewest(before => after ? [...before, ...answer.works] : answer.works);
    setMore(answer.more);
  }), [run, tools.api]);
  useEffect(() => { void load(); }, [load]);
  const decide = (work: KeeperGalleryWork, keep: boolean) => run(work.id, async () => {
    await (keep ? tools.api.keepWork(work.id) : tools.api.takeDownWork(work.id));
    const without = (works: KeeperGalleryWork[]) => works.filter(({ id }) => id !== work.id);
    setReported(works => works && without(works));
    setNewest(works => keep ? works.map(item => item.id === work.id ? { ...item, kept: true } : item) : without(works));
    return `${galleryTitle(work)} ${!keep ? 'is no longer in the gallery' : work.state === 'reported' ? 'is in the gallery again' : 'can appear on the home page now'}.`;
  });
  const cards = (works: KeeperGalleryWork[]) => <ul className="work-cards">
    {works.map((work, index) => <WorkCard key={work.id} work={work} tools={tools} index={index}
      detail={work.reports ? `Reported ${work.reports === 1 ? 'once' : `${work.reports} times`}: ${work.reasons.map(reason => GALLERY_REPORTS[reason]).join('. ')}.${work.kept ? ' Kept.' : ''}` : `${GALLERY_MECHANISMS[work.mechanism]}${work.kept ? ', kept' : ''}`}>
      {!work.kept && <button type="button" className="button" disabled={busy !== null} onClick={() => void decide(work, true)}>Keep</button>}
      <button type="button" className="button danger-text" disabled={busy !== null} onClick={() => tools.confirm(takeDownRequest(work, () => decide(work, false)))}>Take down</button>
    </WorkCard>)}
  </ul>;
  return <section className="section-block" aria-labelledby="keeper-title" data-testid="teacher-keeper">
    <div className="section-head"><h2 id="keeper-title">Gallery</h2><PlayButton /></div>
    <p className="hint">A work that you keep can also appear on the home page, and reports no longer hide it.</p>
    {reported && <><h3>Reported</h3>{reported.length ? cards(reported) : <p className="empty">Nothing is reported.</p>}</>}
    {reported && <><h3>Newest</h3>{newest.length ? cards(newest) : <p className="empty">The gallery is empty.</p>}</>}
    {more && <button type="button" className="button" disabled={busy !== null} onClick={() => void load(more)}>More</button>}
    <ActionLine message={message} />
  </section>;
};
