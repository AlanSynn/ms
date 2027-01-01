// The Project pane's card for everything that shows this project to others. The class entry shows it, so it stays small; the
// dialog comes when it is opened.
import type { ReactNode } from 'react';
import { Upload } from 'lucide-react';

export const ShowCard = ({ share, onOpen }: {
  /** Share link, for a project of a group. */
  share?: ReactNode;
  onOpen: () => void;
}) => <section className="grid gap-2" data-testid="show-it" aria-label="Show it">
  <div className="section-title">Show it</div>
  <button type="button" className="btn-secondary justify-start" data-feature-id="project.gallery" data-testid="gallery-open" onClick={onOpen}>
    <Upload size={16} aria-hidden="true" /> Put in the gallery
  </button>
  {share}
</section>;
