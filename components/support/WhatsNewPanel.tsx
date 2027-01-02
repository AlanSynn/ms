import { useEffect, useRef, useState, type RefObject } from 'react';
import { releaseImageUrl, type ReleaseHighlight, type ReleaseNote } from '../../utils/releaseNotes';
import type { FeatureId } from '../../utils/featureDestinations';

/** Asks for the picture shortly before it comes into view. On a slow connection `loading="lazy"` begins 2,500px ahead, which is most of the history. */
const NoteImage = ({ path, size: [width, height], alt, scrollRoot }: NonNullable<ReleaseHighlight['image']> & { scrollRoot: RefObject<HTMLDivElement | null> }) => {
  const [state, setState] = useState<'away' | 'near' | 'failed'>('away');
  const place = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!place.current) return;
    const observer = new IntersectionObserver(changes => {
      if (!changes.some(change => change.isIntersecting)) return;
      observer.disconnect();
      setState('near');
    }, { root: scrollRoot.current, rootMargin: '200px 0px' });
    observer.observe(place.current);
    return () => observer.disconnect();
  }, [scrollRoot]);
  if (state === 'failed') return <p className="support-muted" role="img" aria-label={alt}>{alt}</p>;
  if (state === 'near') return <img className="release-note-image" decoding="async" width={width} height={height}
    src={releaseImageUrl(path, import.meta.env.BASE_URL)} alt={alt} onError={() => setState('failed')} />;
  return <div ref={place} className="release-note-image" role="img" aria-label={alt}><div style={{ aspectRatio: `${width} / ${height}` }} /></div>;
};

const ReleaseEntry = ({ entry, scrollRoot, onRendered, onReveal, startup }: {
  entry: ReleaseNote;
  scrollRoot: RefObject<HTMLDivElement | null>;
  onRendered: (id: string) => void;
  onReveal: (id: FeatureId) => void;
  startup: boolean;
}) => {
  const element = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!element.current) return;
    let frame = 0;
    const observer = new IntersectionObserver(changes => {
      const visible = changes.some(change => change.isIntersecting && change.intersectionRatio >= 0.1);
      cancelAnimationFrame(frame);
      if (!visible) return;
      frame = requestAnimationFrame(() => {
        onRendered(entry.id);
        observer.disconnect();
      });
    }, { root: scrollRoot.current, threshold: 0.1 });
    observer.observe(element.current);
    return () => { observer.disconnect(); cancelAnimationFrame(frame); };
  }, [entry.id, onRendered, scrollRoot]);
  return <div ref={element} className="release-note" data-release-note-id={entry.id}>
    <div className="release-highlights">
      {entry.highlights.map(highlight => <article key={highlight.title}>
        <h5>{highlight.title}</h5>
        <p>{highlight.text}</p>
        {highlight.image && <NoteImage {...highlight.image} scrollRoot={scrollRoot} />}
        {!startup && highlight.destination && <button className="btn-secondary"
          onClick={() => onReveal(highlight.destination!)}
          aria-label={'Show me: ' + highlight.title}>Show me</button>}
      </article>)}
    </div>
  </div>;
};

export const WhatsNewPanel = ({ entries, onRendered, onReveal, onClose, notice, startup = false }: {
  entries: readonly ReleaseNote[];
  onRendered: (id: string) => void;
  onReveal: (id: FeatureId) => void;
  onClose: () => void;
  /** Why Show me cannot show it now. */
  notice?: string;
  startup?: boolean;
}) => {
  const scrollRoot = useRef<HTMLDivElement>(null);
  const versions = [...new Set(entries.map(entry => entry.version))];
  return <>
    <div className="support-heading release-heading">
      <div><h3>What's new</h3><p className="support-muted">MotionCraft v{__APP_VERSION__}</p></div>
      <button className="btn-secondary" onClick={onClose}>Close</button>
    </div>
    <div ref={scrollRoot} className="release-history" role="region" aria-label="Update history"
      data-testid="release-history" tabIndex={0}>
      {versions.length ? versions.map((version, index) => <section className="release-version-group"
        key={version} aria-label={'Version ' + version} data-release-version={version}>
        <div className="release-version-heading">
          <h4>v{version}</h4>{index === 0 && <span className="release-latest">Latest</span>}
        </div>
        {entries.filter(entry => entry.version === version).map(entry =>
          <ReleaseEntry key={entry.id} entry={entry} scrollRoot={scrollRoot} startup={startup}
            onRendered={onRendered} onReveal={onReveal} />)}
      </section>) : <p>No updates yet.</p>}
    </div>
    <div className="release-footer">
      {notice && <p className="support-notice" role="status">{notice}</p>}
      {entries.length > 1 && <span className="support-muted">Scroll for more updates</span>}
      {startup && <button className="btn-primary release-continue" onClick={onClose}>Continue</button>}
    </div>
  </>;
};
