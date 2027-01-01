// What moves on the home page is what the app builds (RULES.md): the people are its starter figure, and Blueprint calls
// everything on the stage Ready, so each of it could go into the gallery.
import assert from 'node:assert/strict';
import { HOME_GUIDES } from '../landing/content';
import { readFileSync } from 'node:fs';
import { CELL, EDGE, guideStage, heroStage, stageData, stepStage } from '../landing/stage/markup';
import { CAST, CAST_SIZE, castActors, castProject } from '../landing/stage/moves';
import { SAMPLES, pack, placeAt, reachOf, unpack } from '../shared/movingPicture';
import { PEOPLE } from '../utils/people';
import { buildFix } from '../utils/buildReady';
import { createGuideProject } from '../utils/guideFigures';

const starter = createGuideProject('waving-arm');
assert.deepEqual([...new Set(CAST.map(({ person }) => person))].sort(), PEOPLE.map(({ id }) => id).sort(), 'everybody who is drawn is in the cast, once');
assert.equal(CAST.length, PEOPLE.length);
assert.equal(CAST.length % CAST_SIZE, 0, 'the stage is always full');
for (const member of CAST) {
  const project = castProject(member);
  assert.deepEqual(project.skeleton, starter.skeleton, `${member.person} has the joints of the starter figure`);
  assert.deepEqual(project.partOrder, starter.partOrder, `${member.person} has its pieces`);
  for (const id of starter.partOrder) {
    if (!['head', 'torso'].includes(id)) assert.deepEqual(project.parts[id].contourPoints, starter.parts[id].contourPoints, `${member.person}: ${id} keeps its cut line`);
  }
  assert.equal(project.mechanisms.length, member.swings.length, `${member.person} has a mechanism for each limb that moves`);
  assert.equal(buildFix(project), undefined, `Blueprint calls ${member.person} Ready`);
}
for (const id of HOME_GUIDES) assert.equal(buildFix(createGuideProject(id)), undefined, `Blueprint calls ${id} Ready`);

const { cast, guides } = stageData();
for (const actor of [...cast, ...Object.values(guides)]) {
  for (const { at } of [...actor.pieces, ...actor.links, ...actor.pins]) {
    const track = unpack(at);
    assert.deepEqual(pack(track), [...at]);
    assert.ok(track.length === 3 || track.length === SAMPLES * actor.turns * 3, `${actor.label}: still, or a place for every moment`);
    assert.equal(placeAt(track, 0.3), placeAt(track, 0.3 + actor.turns), `${actor.label} comes back without a jump`);
  }
}

// Nobody reaches over the edge of the board, with links, wheel (its arrows are 6 mm outside) and all. Anybody can stand at an end: a phone shows two.
const room = CELL.width / 2 + EDGE;
for (const actor of castActors()) {
  const [left, top, right, bottom] = reachOf(actor);
  assert(left >= -room && right <= room - 6 && top >= CELL.y + 6 && bottom <= CELL.y + CELL.height, `${actor.label}: ${[left, top, right, bottom].map(Math.round)} stays on the board`);
}
const stageCss = readFileSync('landing/stage/stage.css', 'utf8');
for (const people of [CAST_SIZE, 2]) assert(stageCss.includes(`padding: 0 calc(100% * ${EDGE} / ${people * CELL.width + 2 * EDGE});`), `the board has ${EDGE} mm beside ${people} people`);

// The pictures are whole without script, and say what they show.
const film = heroStage();
assert.equal(film.match(/<svg class="actor"/g)?.length, CAST_SIZE);
assert.match(film, /role="img" aria-label="People, each moved by their own links\. One waves, one raises both hands, one kicks, /);
assert.match(film, /<button class="button" type="button" hidden data-film-toggle>Pause<\/button>/, 'Pause needs script, so it starts hidden');
for (const id of HOME_GUIDES) assert.match(guideStage(id), /<svg [^>]*role="img" aria-label="[^"]{12,}"/);
const markup = [film, ...HOME_GUIDES.map(guideStage), stepStage('draw'), stepStage('find')].join('');
const ids = [...markup.matchAll(/\sid="([^"]+)"/g)].map(([, id]) => id);
assert.equal(new Set(ids).size, ids.length, 'every id stands once on the page');
assert.doesNotMatch(markup, /\sstyle="|NaN|undefined/);

console.log('landing stage contract passed');
