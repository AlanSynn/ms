import { CLASSROOM_STUDY as study, KIT_DIR, LANDING_IMAGES, LANDING_KIT_GROUPS, LANDING_STEPS,
  characterExamples, landingJournal, landingMechanisms, type LandingImage } from '../content';
import { escapeHtml as text } from '../page';
import { stageIconSvg } from '../icons';
import { studies, type Study } from './studies';
import { plate } from './plate/page';
import { figure } from './instrument/hero';

const guides = characterExamples();
const image = (img: LandingImage, lazy = true) =>
  `<img src="../../landing/images/${img.file}" width="${img.width}" height="${img.height}" alt="${text(img.alt)}"${lazy ? ' loading="lazy"' : ''}>`;
const ordered = (slug: Study) => [...guides].sort((a, b) =>
  Number(b.id === studies[slug].guide) - Number(a.id === studies[slug].guide));
const downloads = (e: typeof guides[number]) =>
  `<div class="row-actions">${Object.entries(e.downloads).map(([format, path]) =>
    `<a class="action" href="../../${path}" download aria-label="${e.title} ${format.toUpperCase()}">${format.toUpperCase()} ↓</a>`).join('')}</div>`;
const classroom = (slug: Study) => `../../class/studies/${slug}/`;

const later = (img: LandingImage) =>
  `<img data-src="../../landing/images/${img.file}" width="${img.width}" height="${img.height}" alt="${text(img.alt)}">`;

export function tour(slug: Study) {
  const lesson = studies[slug];
  return `<div class="paper">
    <section class="spread">
      <div><h2>${lesson.question}</h2><p>${lesson.activity}</p><a class="action primary" href="students.html">Try a guide →</a></div>
      <ol class="steps">${LANDING_STEPS.map((s,i) =>
        `<li><span aria-hidden="true">${stageIconSvg(s.stage)}</span><div><b>${i+1}. ${s.title}</b> ${s.text}</div></li>`).join('')}</ol>
    </section>
    <section class="spread band">
      <figure>${later(LANDING_IMAGES.hero)}<figcaption>Waving arm in Path</figcaption></figure>
      <div><h2>One lesson, start to finish</h2>
      <p>${lesson.teach}</p><div class="row-actions"><a class="action" href="teachers.html">Plan a lesson</a><a class="action" href="kits.html">Cut and build</a></div></div>
    </section>
    <section class="spread"><div><h2>In the classroom</h2><p>${study.lead}</p><a class="action" href="research.html">Explore the research →</a></div>
    <figure class="study-photo">${later(study.photos.at(-1)!)}<figcaption>${study.photos.at(-1)!.caption} · Earlier version</figcaption></figure></section>
  </div>`;
}

export function teachers(slug: Study, classSpace: boolean) {
  const examples = ordered(slug);
  const journal = landingJournal();
  return `<div class="paper">
  <section class="lesson">
    <div class="intro"><h1>Plan a lesson</h1>
    ${classSpace ? `<a class="action" href="${classroom(slug)}">Class space →</a>` : ''}</div>
    <div class="choose no-print">
    ${examples.map((e,i) => `<button data-pick="${e.id}" aria-pressed="${i === 0}">${e.title}</button>`).join('')}
    </div>
    ${examples.map((e,i) => `<div class="plan" data-panel="${e.id}" ${i?'hidden':''}>
      <figure>${image(e.image, i > 0)}<figcaption>${e.mechanism} · ${e.title}</figcaption></figure>
      <div><h2>${e.outcome}</h2>
        <p>${e.notes[0][1]}</p>
        <dl>${e.notes.slice(1).map(([k,v])=>`<div><dt>${k}</dt><dd>${text(v)}</dd></div>`).join('')}</dl>
        <p class="cut">Character cut sheet</p>${downloads(e)}
      </div>
    </div>`).join('')}
    <div class="send">
      <label><input type="checkbox" id="journal" value="${journal.key}"> ${journal.label} questions</label>
      <div class="row-actions"><button class="action primary" data-copy>Copy link</button><button class="action" data-qr>Show QR</button>
      <a class="action" id="lesson" href="../../${examples[0].href}">Open guide ↗</a>
      <button class="action" data-print>Print lesson</button></div>
    </div>
    <div class="share-status" role="status"></div>
    <dialog aria-labelledby="qr-title"><h2 id="qr-title"></h2><svg role="img" aria-label="Lesson QR code"><path/></svg>
    <form method="dialog"><button class="action">Close</button></form></dialog>
  </section>
  <section class="spread band"><div><h2>At the table</h2>
    <p>${studies[slug].teach}</p><a class="action" href="./">Show ${studies[slug].name} →</a></div>
    <ol class="flow"><li>Share the guide link or show its QR code. The Motion journal adds a question in Foundry and another in Assembly.</li>
    <li>Have each group change one motion, then compare the result to the original.</li>
    <li>Choose Blueprint to download the build PDF for the changed project. <a href="kits.html">Get kit parts</a></li>
    <li>Choose Save Project and keep the .motioncraft file. Next class, choose Open Project on any computer. The browser backup stays on this device.</li>
    ${classSpace ? `<li>To continue as a group, print group cards in <a href="${classroom(slug)}">Class space</a>. Leave student names out. Have groups join with their card before starting.</li>` : ''}</ol>
  </section></div>`;
}

export function kits(slug: Study) {
  return `<div class="paper">
  <section class="spread parts">
    <div><h1>Cut and build</h1><p>Print the original character on Letter paper at 100%. For a project you changed, use Download Build PDF in Blueprint.</p>
    ${ordered(slug).map(e=>`<div class="line"><b>${e.title}</b>${downloads(e)}</div>`).join('')}
    </div><figure>${image(LANDING_IMAGES.cutSheet, false)}<figcaption>Waving arm · Letter</figcaption></figure>
  </section>
  <section class="spread band"><div><h2>Kit parts</h2>
  <p>Use a board with 15 × 15 holes. Check for 20 mm between hole centers and a 4 mm hole diameter before cutting.</p>
  <p>The board file is under Laser cutter.</p></div>
  <div>${LANDING_KIT_GROUPS.map((group,i)=>`<details ${i===0?'open':''}>
    <summary>${group.title}</summary><p>${group.text}</p>
    ${group.files.map(file=>`<div class="line"><div><b>${file.title}</b><br>${file.detail} · ${file.size}</div><a class="action" download href="../../${KIT_DIR}${file.file}" aria-label="Download ${file.title}">SVG ↓</a></div>`).join('')}</details>`).join('')}</div>
  </section>
  <section class="spread"><figure>${image(LANDING_IMAGES.assembly)}<figcaption>Assembly · Follow the numbered steps</figcaption></figure>
    <div><h2>How it moves</h2>${landingMechanisms().map(m=>`<details><summary>${text(m.label)}</summary>
    <p>${text(m.summary)}</p><p><b>${text(m.seenIn)}</b> · ${text(m.watchFor)}</p>
    ${m.video ? `<a class="action" href="${text(m.video)}" target="_blank" rel="noopener noreferrer">Watch on YouTube ↗</a>` : ''}</details>`).join('')}</div></section>
  </div>`;
}

function evidence() {
  return `<section class="paper evidence" id="classrooms"><div class="intro"><h2>Classroom study</h2><p>${study.lead} These observations tell us about classroom use. They do not establish learning gains or evaluate the current version.</p></div>
  <ul class="counts">${study.stats.map(stat=>`<li><strong>${stat.value}</strong>${stat.label}</li>`).join('')}</ul>
  <div class="photos" tabindex="0" role="region" aria-label="Scroll through classroom photos">${study.photos.map(p=>`<figure>${image(p)}<figcaption>${p.caption}</figcaption></figure>`).join('')}</div>
  <p class="meta">${study.note}</p>
  <div class="quotes">${study.quotes.map(q=>`<blockquote>${q.lead} <q>${text(q.quote)}</q><cite>${q.by}</cite></blockquote>`).join('')}</div>
  </section>`;
}

export function research(slug: Study, version: string) {
  const s = studies[slug];
  const protocol = `<section id="protocol" class="spread paper protocol">
    <div><h2>${s.research}</h2><p>Proposed study · ${s.name}</p>
      <div class="row-actions"><a class="action" href="./">Try ${s.name}</a><button class="action" data-print>Print protocol</button></div>
    </div>
    <div>${[['Compare',s.compare],['Transfer task',s.transfer],['Measure',s.measure]].map(([title,desc])=>`<h3>${title}</h3><p>${desc}</p>`).join('')}</div>
  </section>`;
  return `<section class="paper research">
    <div><h1>MotionCraft research</h1>
    <p>How does a motion someone draws become a mechanism they can build?</p>
    <nav class="row-actions"><a class="action" href="#classrooms">Classroom study</a>
    <a class="action" href="#figure">Motion data</a><a class="action" href="#protocol">Study plan</a></nav></div>
    ${plate(slug)}
  </section>
  ${slug === 'instrument' ? figure()+protocol+evidence() : slug === 'field' ? evidence()+protocol+figure() : protocol+figure()+evidence()}
  <section class="paper spread band"><div><h2>Reproduce a figure</h2>
    <p>MotionCraft v${version} · Compare the simulations with the downloadable samples. The code describes how crank angles are aligned before sampling.</p></div>
    <div class="row-actions"><a class="action" href="https://github.com/AlanSynn/ms/tree/main/landing/studies/instrument">Figure source ↗</a>
    <a class="action" href="https://github.com/AlanSynn/ms">Source code ↗</a>
    <a class="action" href="mailto:hello@motioncraft.org">Contact Alan Synn</a></div>
  </section>`;
}

export function privacy(slug: Study, classSpace: boolean) {
  const room = classroom(slug);
  return `<section class="paper spread privacy"><div><h1>Privacy</h1><p>Alan Synn, a researcher at the Georgia Institute of Technology, runs MotionCraft for free.</p>
    <a class="action" href="mailto:hello@motioncraft.org">hello@motioncraft.org</a></div>
    <div><h2>Student projects</h2>
    <p>MotionCraft has no analytics. Students save files and the browser keeps a backup. Imported pictures lose the location, time and camera details.</p>
    ${classSpace ? `<p>Students join with a group card. Only a group that joins uploads its projects. Its teacher signs in with Google and can export or delete the projects. Leave student names out.</p>
    <p>A class is deleted 30 days after archiving or 13 months after creation, whichever comes first.</p>
    <div class="row-actions"><a class="action" href="${room}privacy/">Privacy notice</a><a class="action" href="${room}terms/">Teacher terms</a><a class="action" href="${room}schools/">For schools</a></div>` :
    '<p>Projects are never uploaded.</p>'}
    <h3>Feedback</h3><p>Send posts a public report to GitHub. Leave out names and personal information.</p>
    <h3>Videos</h3><p>Videos load only on request. A video link opens YouTube.</p></div>
    </section>`;
}
