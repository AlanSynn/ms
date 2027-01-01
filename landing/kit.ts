// The page `kit/`: how a class cuts and builds, and the files of the MotionCraft kit for a printer and a laser cutter.
import { KIT_DIR, LANDING_IMAGES, LANDING_KIT_GROUPS } from './content';
import { KIT_HREF, escapeHtml as text, img, renderSitePage, type Site } from './shell';

const ROOT = '../';

const main = `<section class="section page-top">
<div class="inner">
<h1>Cut and build</h1>
<div class="build-grid">
<div>
<ol class="build-steps">
<li><strong>Print at 100% scale.</strong> Choose Actual size in the print dialog so the holes line up with the board.</li>
<li><strong>Cut out the parts</strong> and make each marked 4 mm hole.</li>
<li><strong>Join moving parts</strong> with paper fasteners and 10 mm spacers, loose enough to turn.</li>
<li><strong>Follow Assembly in MotionCraft.</strong> Each step names the board hole and the order to stack the parts.</li>
<li><strong>Turn the input link or drive gear</strong> and check that every joint moves freely.</li>
</ol>
<p class="after-steps">To print the parts and the build steps together, open a guide and choose Download Build PDF in Blueprint.</p>
</div>
<figure>${img(LANDING_IMAGES.assembly, 'shot', ROOT)}</figure>
</div>
</div>
</section>
<section class="section band" aria-labelledby="kit-title">
<div class="inner kit">
<figure class="sheet-figure">${img(LANDING_IMAGES.cutSheet, 'sheet', ROOT)}<figcaption>A cut sheet: the cut parts of each guide fit one or two Letter pages.</figcaption></figure>
<div>
<h2 id="kit-title">MotionCraft kit</h2>
<p class="section-lead">The files fit the board that MotionCraft opens with: 15 × 15 holes, 20 mm apart. Gears, links, and spacers use 4 mm holes at the same spacing.</p>
${LANDING_KIT_GROUPS.map(group => `<div class="file-group">
<h3>${text(group.title)}</h3>
<p class="hint">${text(group.text)}</p>
<ul class="file-list">
${group.files.map(file => `<li class="file"><span class="file-name"><strong>${text(file.title)}</strong><span>${text(file.detail)}</span></span><span class="file-size">${text(file.size)}</span><span class="file-links">${([[file.pdf, 'PDF'], [file.file, 'SVG']] as const).flatMap(([name, kind]) => name
  ? [`<a class="button" href="${ROOT}${KIT_DIR}${name}" download aria-label="Download ${text(file.title)} (${kind})">${kind}</a>`] : []).join('')}</span></li>`).join('\n')}
</ul>
</div>`).join('\n')}
</div>
</div>
</section>`;

export const renderKitPage = (site: Site) => renderSitePage({
  here: KIT_HREF, title: 'Cut and build', site, main,
  description: 'How to print, cut out and build a MotionCraft project, and the files of the MotionCraft kit for a printer and a laser cutter.',
});
