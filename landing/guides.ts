// The page `guides/`: a card for every guide that the app offers, with its link, its cut sheet and its teacher notes, and
// what its mechanisms do.
import { APP_HREF, JOURNAL_KEY, landingExamples, landingJournal, landingMechanisms } from './content';
import { GUIDES_HREF, escapeHtml as text, img, renderSitePage, type Site } from './shell';

const ROOT = '../';

// Copy link and the journal toggle need script; without it both stay hidden and
// every link still works.
export const guidesScript = () => `(function(){
var journal=document.getElementById('journal-toggle');
var links=document.querySelectorAll('a[data-lesson]');
function sync(){for(var i=0;i<links.length;i++){links[i].setAttribute('href',${JSON.stringify(`${ROOT}${APP_HREF}?lesson=`)}+encodeURIComponent(links[i].getAttribute('data-lesson'))+(journal&&journal.checked?${JSON.stringify(`&assessment=${JOURNAL_KEY}`)}:''));}}
if(journal){journal.closest('[data-journal]').hidden=false;journal.addEventListener('change',sync);sync();}
var buttons=document.querySelectorAll('button[data-copy]');
for(var j=0;j<buttons.length;j++)(function(button){
var link=document.getElementById(button.getAttribute('data-copy'));
var status=document.getElementById(button.getAttribute('data-status'));
button.hidden=false;
button.addEventListener('click',function(){
var url=link.href;
function done(){status.textContent='Link copied.';}
function fail(){status.textContent='Copy this link: '+url;}
if(navigator.clipboard&&window.isSecureContext)navigator.clipboard.writeText(url).then(done,fail);else fail();
});
})(buttons[j]);
})();`;

// The id of a card is in links from the time when the cards were on the home page.
const renderGuide = (guide: ReturnType<typeof landingExamples>[number]) => {
  const label = text(guide.title);
  return `<li class="example" id="example-${guide.id}">
${img(guide.image, 'example-image', ROOT)}
<div class="example-body">
<h2>${label}</h2>
<p class="outcome">${text(guide.outcome)}</p>
<ul class="cues" aria-label="What students do">
<li><strong>Change</strong> ${text(guide.change)}</li>
<li><strong>Build</strong> ${text(guide.build)}</li>
</ul>
<div class="example-actions">
<a class="button" id="open-${guide.id}" href="${ROOT}${guide.href}" data-lesson="${guide.id}" aria-label="Open guide: ${label}">Open guide</a>
<button class="button" type="button" hidden data-copy="open-${guide.id}" data-status="copied-${guide.id}" aria-label="Copy link: ${label}">Copy link</button>
</div>
<p class="copy-status" id="copied-${guide.id}" role="status"></p>
<p class="downloads"><span>Cut sheet</span><a href="${ROOT}${guide.downloads.pdf}" download aria-label="${label} cut sheet (PDF)">PDF</a><a href="${ROOT}${guide.downloads.svg}" download aria-label="${label} cut sheet (SVG)">SVG</a></p>
<details class="notes">
<summary>Teacher notes</summary>
<dl>
${guide.notes.map(([term, detail]) => `<div><dt>${text(term)}</dt><dd>${text(detail)}</dd></div>`).join('\n')}
<div><dt>Mechanism</dt><dd>${text(guide.mechanism)}</dd></div>
</dl>
</details>
</div>
</li>`;
};

const main = () => `<section class="section page-top">
<div class="inner">
<h1>Guides</h1>
<p class="lead">Each guide opens in MotionCraft as a ready project with a character or one object, a motion, and a mechanism. Students change it to make it their own, then print the parts.</p>
<div class="journal" data-journal hidden>
<label class="toggle-row"><span>Add journal questions to these links</span><input type="checkbox" id="journal-toggle"></label>
<p class="hint">${text(landingJournal().label)}: students answer one question in Foundry and one in Assembly.</p>
</div>
<ul class="examples">
${landingExamples().map(renderGuide).join('\n')}
</ul>
</div>
</section>
<section class="section band" aria-labelledby="mechanisms-title">
<div class="inner">
<h2 id="mechanisms-title">Mechanisms</h2>
<ul class="mechanisms">
${landingMechanisms().map(mechanism => `<li class="mechanism">
<h3>${text(mechanism.label)}</h3>
<p>${text(mechanism.summary)}</p>
<dl>
<div><dt>Seen in</dt><dd>${text(mechanism.seenIn)}</dd></div>
<div><dt>Watch for</dt><dd>${text(mechanism.watchFor)}</dd></div>
</dl>
${mechanism.video ? `<p><a href="${text(mechanism.video)}" rel="noopener">${text(mechanism.label)} video on YouTube</a></p>` : ''}
</li>`).join('\n')}
</ul>
<p class="hint">The video links on this page open youtube.com.</p>
</div>
</section>`;

export const renderGuidesPage = (site: Site) => renderSitePage({
  here: GUIDES_HREF, title: 'Guides', site, main: main(), script: guidesScript(),
  description: 'Ready projects to open and change, each with a cut sheet and teacher notes, and the mechanisms that move them.',
});
