// The page `classrooms/`: the classroom study in full, only from CLASSROOM_STUDY.
import { CLASSROOM_STUDY as study } from './content';
import { CLASSROOMS_HREF, escapeHtml as text, img, renderSitePage, type Site } from './shell';

const main = `<section class="section page-top">
<div class="inner">
<h1>Used in real classrooms</h1>
<p class="lead">${text(study.lead)}</p>
<ul class="stats">
${study.stats.map(stat => `<li><strong>${text(stat.value)}</strong> ${text(stat.label)}</li>`).join('\n')}
</ul>
<ul class="quotes" aria-label="What the teachers said">
${study.quotes.map(quote => `<li><p class="quote">${quote.lead ? `${text(quote.lead)} ` : ''}<q>${text(quote.quote)}</q></p><p class="quote-by">${text(quote.by)}</p></li>`).join('\n')}
</ul>
</div>
</section>
<section class="section band" aria-labelledby="photos-title">
<div class="inner">
<h2 id="photos-title">Photos from the classes</h2>
<p class="section-lead">${text(study.note)}</p>
<ul class="photos">
${study.photos.map(photo => `<li><figure>${img(photo, 'photo', '../')}<figcaption>${text(photo.caption)}</figcaption></figure></li>`).join('\n')}
</ul>
</div>
</section>`;

export const renderClassroomsPage = (site: Site) => renderSitePage({
  here: CLASSROOMS_HREF, title: 'Used in real classrooms', site, main,
  description: 'What three teachers did with an earlier version of MotionCraft in four classes, in numbers, photos and their own words.',
});
