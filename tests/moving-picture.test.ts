// The picture that the gallery, the class wall and the home page show of a project: it moves as the app does, it is small, and
// one that somebody else made can do nothing on a page.
import assert from 'node:assert/strict';
import { gzipSync } from 'node:zlib';
import { boxOf, pack, parsePicture, pictureMarkup, placeAt, SAMPLES, unpack, withTracks, type MovingPicture } from '../shared/movingPicture';
import { SCENE_PX_PER_MM } from '../utils/coordinates';
import { validateForFabrication } from '../utils/fabricationValidation';
import { createGuideProject } from '../utils/guideFigures';
import { holdsPicture } from '../utils/holdsPicture';
import { motionPreviewForProject } from '../utils/motion';
import { movingPicture } from '../utils/movingPicture';
import { createSampleProject } from '../utils/project';
import { galleryWorks } from './galleryWorks';

const works = Object.entries(galleryWorks());
for (const [name, project] of works) {
  assert.deepEqual(validateForFabrication(project).issues, [], `${name} is ready to build`);
  assert.equal(holdsPicture(project), false, `${name} holds no picture from a file`);
  const picture = movingPicture(project);
  const sent = JSON.stringify(withTracks(picture, pack));
  assert.equal(JSON.stringify(parsePicture(JSON.parse(sent))), sent, `${name} goes through the check as it is`);
  assert(gzipSync(sent).length < 12_000, `${name}: ${gzipSync(sent).length} bytes`);
  assert.deepEqual(withTracks(withTracks(picture, pack), unpack), picture);

  // The pieces are where the app has them, also after the first turn.
  const owners = [...Object.values(project.parts), ...Object.values(project.sceneObjects)];
  assert.equal(picture.pieces.length, owners.length);
  for (const turn of [0, 0.25, 0.6, picture.turns - 0.5]) {
    const { parts, sceneObjects } = motionPreviewForProject(project, project.mechanisms, turn * 2 * Math.PI);
    const inApp = owners.map(owner => (parts[owner.id] ?? sceneObjects?.[owner.id] ?? owner).transform)
      .map(({ x, y, rotation }) => placeAt([x, -y].map(value => Math.round(value * 10 / SCENE_PX_PER_MM)).concat(Math.round(-rotation * 10)), 0)).sort();
    const drawn = picture.pieces.map(({ at }) => placeAt(at.length === 3 ? at : at.slice(turn * SAMPLES * 3, turn * SAMPLES * 3 + 3), 0)).sort();
    assert.deepEqual(drawn, inApp, `${name} after ${turn} turns`);
  }
  for (const { at } of [...picture.pieces, ...picture.links, ...picture.pins]) assert.equal(placeAt(at, 0.3), placeAt(at, 0.3 + picture.turns), `${name} comes back without a jump`);
  assert(picture.wheel, `${name} can be turned`);
  assert(boxOf(picture).every(Number.isFinite));
  assert.doesNotMatch(pictureMarkup(picture, name, 0.4), /NaN|undefined|\sstyle=/);
}

const pictures = Object.fromEntries(works.map(([name, project]) => [name, movingPicture(project)]));
assert.equal(pictures.gears.turns, 3, 'the big gear comes round after three turns of the small one');
assert.equal(pictures.marching.pieces.length, 14);
assert(pictures.marching.links.length === 6, 'both mechanisms');
assert.deepEqual(pictures.bird.pins.filter(({ front }) => front).length, 2, 'an object is held by two pins');

// All of the paint, and what is erased shows the piece.
const body = pictures.painted.pieces.find(({ paint }) => paint.length)!;
assert.deepEqual(body.paint.map(stroke => 'dot' in stroke ? 'dot' : stroke.width ? 'line' : 'fill'), ['fill', 'dot', 'line', 'line', 'dot', 'line']);
assert.deepEqual(body.paint[0], { path: 'M-40 80L40 80L40 20L-40 20', color: '#e53935' }, 'a rectangle stays one');
assert.equal(body.paint[5].color, body.fill);

// Without a mechanism the figure stands still, on the class wall.
const still = movingPicture(createSampleProject());
assert(still.pieces.length > 10 && still.pieces.every(({ at }) => at.length === 3) && !still.links.length && !still.wheel);
assert.doesNotMatch(pictureMarkup(still, 'still'), /data-wheel/);
assert(parsePicture(JSON.parse(JSON.stringify(still))));

// Somebody can send anything. Only what the app makes gets through.
const good = JSON.parse(JSON.stringify(withTracks(movingPicture(createGuideProject('stepping-tiger')), pack)));
const changed = (change: (picture: any) => void) => { const picture = structuredClone(good); change(picture); return parsePicture(picture); };
assert(changed(() => {}));
const refused: Record<string, (picture: any) => void> = {
  'a script in an outline': picture => { picture.pieces[0].cut = 'M0 0L1 1Z"/><script>alert(1)</script>'; },
  'an address as color': picture => { picture.pieces[0].fill = 'url(https://example.org/a.svg#a)'; },
  'a color name': picture => { picture.links[0].color = 'red'; },
  'text for a number': picture => { picture.pieces[0].size = '1'; },
  'paint that is no line': picture => { picture.pieces[0].paint = [{ path: 'M0 0A1 1 0 0 1 2 2', color: '#000000' }]; },
  'a dot with text': picture => { picture.pieces[0].paint = [{ dot: [0, 0, '1" onload="alert(1)', 1], color: '#000000' }]; },
  'a number without end': picture => { picture.pieces[0].at = [0, 0, 1e300]; },
  'half a place': picture => { picture.pieces[0].at = [0, 0, 0.5]; },
  'a turn too short': picture => { picture.links[0].at = picture.links[0].at.slice(3); },
  'too many turns': picture => { picture.turns = 25; },
  'too many pieces': picture => { picture.pieces = Array.from({ length: 161 }, () => picture.pieces[0]); },
  'no pins': picture => { delete picture.pins; },
};
for (const [what, change] of Object.entries(refused)) assert.equal(changed(change), undefined, what);
for (const nothing of [undefined, null, [], 'M0 0Z', 7, {}]) assert.equal(parsePicture(nothing), undefined);
assert.deepEqual(changed(picture => { picture.label = 'Anna'; picture.pieces[0].name = 'Anna'; }), good, 'what a picture does not have is left out');

// Should one get past the check, it still cannot leave its attribute.
const bad = '"><img src=x onerror=alert(1)>';
const hostile = {
  turns: 1, links: [{ path: bad, color: bad, at: [0, 0, 0] }], pins: [{ at: [bad, 0, 0], front: true }], wheel: [bad, 0, 0],
  pieces: [{ cut: bad, fill: bad, size: bad, pin: [bad, bad], shift: [0, 0], at: [bad, 0, 0], paint: [{ dot: [bad, 0, 0, 0], color: bad }, { path: bad, width: bad, color: bad }, { path: bad, color: bad }] }],
} as unknown as MovingPicture;
assert.doesNotMatch(pictureMarkup(hostile, 'bad'), /<img|onerror="|"">|<script/);

console.log('moving picture ok: as in the app, small, and harmless whoever made it');
