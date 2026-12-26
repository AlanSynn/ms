import { CLASSROOM_STUDY } from '../../content';

const prompts = {
  'classroom-drawing.webp': 'Sketch a character. Mark the joints that should bend.',
  'classroom-links.webp': 'Match each link on screen to a piece on the table.',
  'classroom-fastening.webp': 'Turn each joint by hand. Which one feels tight?',
  'classroom-parts.webp': 'Lay out the pieces. Which ones need to overlap?',
  'classroom-automaton.webp': 'Turn the crank. Does the hand follow the path you drew?',
};

export function hero(): string {
  const photos = CLASSROOM_STUDY.photos.filter(photo => Object.hasOwn(prompts, photo.file));
  const arrow = '<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><path d="M3 12h17m-7-7 7 7-7 7"/></svg>';
  return `<section class="field">
    <div class="field-intro">
      <h1>MotionCraft</h1>
      <div>
        <p>Draw a motion. Find a mechanism. Bring your character to life in cardboard.</p>
        <a class="action primary" href="../../app/">Open MotionCraft</a>
        <a class="action" href="teachers.html">Plan a lesson</a>
      </div>
    </div>
    <div class="field-roll" tabindex="0" role="region" aria-label="Classroom photos from an earlier version">
      ${photos.map(({ file, width, height, alt, caption }, index) => `
        <figure ${file === 'classroom-fastening.webp' ? 'class="current"' : ''}>
          <img src="../../landing/images/${file}" alt="${alt}" width="${width}" height="${height}" draggable="false">
          <figcaption>
            <span>0${index + 1} &nbsp; / &nbsp; ${caption}</span>
            <strong>${prompts[file as keyof typeof prompts]}</strong>
          </figcaption>
        </figure>`).join('')}
    </div>
    <div class="field-footer">
      <a href="research.html">From the classroom study</a>
      <div hidden>
        <button aria-label="Previous photo">${arrow}</button>
        <button aria-label="Next photo">${arrow}</button>
      </div>
    </div>
  </section>`;
}
