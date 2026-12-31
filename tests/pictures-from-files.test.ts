import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { assertLocalSceneObjectSvg, sceneObjectSvgDimensions, validateSceneObjectImageDimensions } from '../runtime/import/sceneObjectImagePolicy';
import { runProjectImportJob } from '../runtime/import/projectImportJob';
import { createPortableProjectBlob } from '../runtime/persistence/projectDownloadJob';
import { decodeVersion, encodeVersion } from '../runtime/versions/versionCodec';
import { appendArtworkOperation, artworkForOwner } from '../utils/artwork';
import { createBuildPlanV1 } from '../utils/buildPlan';
import { validateForFabrication } from '../utils/fabricationValidation';
import { createGuideProject } from '../utils/guideFigures';
import { holdsPicture } from '../utils/holdsPicture';
import { applyProjectAction, CLASSROOM_LESSONS, createDefaultSceneObject, createEmptyProject, createSampleProject } from '../utils/project';
import { assertProjectRoundTrip } from '../utils/projectSerialization';

/**
 * The app brings in no picture from a file. Projects from before still have theirs: MotionCraft 0.0.33 wrote this file, after
 * it took in a character file with a PNG for each of three pieces, and with Import object the PNG of a kite, painted over.
 */
const file = () => new File([readFileSync('tests/fixtures/pictures-from-files.motioncraft')], 'kite.motioncraft');
const { project } = await runProjectImportJob(file());
const pictures = ({ parts, sceneObjects }: typeof project) => [...Object.values(parts), ...Object.values(sceneObjects)].map(({ id, textureUrl }) => [id, textureUrl]);

assert.deepEqual(project.partOrder, ['torso', 'right_arm_upper', 'right_arm_lower']);
assert.equal(pictures(project).filter(([, picture]) => picture?.startsWith('data:image/png;base64,')).length, 4);
const [kite] = Object.values(project.sceneObjects);
assert.equal(kite.fabrication, 'cuttable');
assert.deepEqual([kite.artwork!.sourceImage?.asset, kite.artwork!.operations.map(({ kind }) => kind)], ['textureUrl', ['brush']], 'its paint lies on its picture');

// It moves, and it can be built as it was.
assert.deepEqual(validateForFabrication(project).errors, []);
const { character, objects } = createBuildPlanV1(project);
assert.deepEqual([...character.parts, ...objects.parts].map(({ artwork }) => artwork.ownerId).sort(), [...project.partOrder, kite.id].sort());

// It saves again as before: in a file, and in a version or a class save, which keep the pictures beside the project.
assertProjectRoundTrip(project, (await runProjectImportJob(new File([createPortableProjectBlob(project)], 'again.motioncraft'))).project);
const saved = await encodeVersion(project);
assert.equal(saved.assetIds.length, new Set(pictures(project).map(([, picture]) => picture)).size);
assert.deepEqual(pictures(await decodeVersion(saved.snapshot, saved.snapshotId, saved.assets)), pictures(project));

// ---- Whether a project holds a picture from a file.
assert.equal(holdsPicture(project), true);
const onlyKite = { ...project, parts: {} };
const onlyBody = { ...project, sceneObjects: {} };
assert.deepEqual([holdsPicture(onlyKite), holdsPicture(onlyBody)], [true, true]);
const cleared = applyProjectAction(onlyKite, { type: 'update_scene_object', objectId: kite.id, updates: { visible: false, artwork: undefined } });
assert.equal(holdsPicture(cleared), true, 'a hidden picture is still in the project');
assert.equal(holdsPicture({ ...onlyKite, sceneObjects: {}, characterPackage: { ...project.characterPackage!, sourceTextureUrl: kite.textureUrl } }), true);

// What the app makes holds none, also where a piece of the starter figure still has the flat picture that the app drew for it.
const starter = createSampleProject({ includeMechanism: true });
assert(starter.parts.torso.textureUrl?.startsWith('data:image/svg+xml;utf8,'));
for (const made of [createEmptyProject(), starter, ...CLASSROOM_LESSONS.map(({ id }) => createGuideProject(id))]) {
  assert.equal(holdsPicture(made), false, made.metadata.name);
  assert.equal(holdsPicture((await runProjectImportJob(new File([createPortableProjectBlob(made)], 'made.motioncraft'))).project), false);
}
const { torso } = starter.parts;
const painted = appendArtworkOperation(artworkForOwner(torso), { id: 'dot', kind: 'ellipse', from: { x: -9, y: -9 }, to: { x: 9, y: 9 }, color: '#ef4a3c' });
assert.equal(holdsPicture(applyProjectAction(starter, { type: 'update_part', partId: 'torso', updates: { artwork: painted } })), false);
assert.equal(holdsPicture({ ...starter, sceneObjects: { star: createDefaultSceneObject('star', 'star') } }), false);
/** What the app drew before June 2026 for the same pieces. */
const withTorso = (svg: string) => ({ ...starter, parts: { torso: { ...torso, textureUrl: `data:image/svg+xml;utf8,${encodeURIComponent(svg)}` } } });
const rounded = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 90 120"><rect width="100%" height="100%" rx="18" fill="#22c55e"/></svg>';
assert.equal(holdsPicture(withTorso(rounded)), false);
for (const other of [
  rounded.replace('<rect', '<image href="data:image/png;base64,AAAA"/><rect'), rounded.replace('</svg>', '<text>Hello</text></svg>'),
  rounded.replace('#22c55e', 'url(#a)'), '%', '',
]) assert.equal(holdsPicture(withTorso(other)), true, `${other || 'nothing'} is not a drawing of the app`);

// ---- What such a picture may be. A file is untrusted, so its size is read before a browser decodes it.
assert.throws(
  () => validateSceneObjectImageDimensions({ width: 8_000, height: 8_000 }),
  /2048 px or 4 megapixel classroom limit/,
);
assert.deepEqual(
  validateSceneObjectImageDimensions({ width: 2_000, height: 2_000 }),
  { width: 2_000, height: 2_000 },
);
assert.throws(
  () => validateSceneObjectImageDimensions({ width: 8_192, height: 8_192 }),
  /2048 px or 4 megapixel classroom limit/,
  "a tiny compressed 8192 by 8192 header is rejected before image decode",
);
assert.deepEqual(
  sceneObjectSvgDimensions('<svg viewBox="0 0 96 120"></svg>'),
  { width: 96, height: 120 },
);
assert.throws(
  () => assertLocalSceneObjectSvg('<svg><image href="https://example.com/a.png"/></svg>'),
  /local artwork only/,
);
assert.throws(
  () => assertLocalSceneObjectSvg(
    '<svg width="1" height="1"><image href="data:image/png;base64,AAAA"/></svg>',
  ),
  /local artwork only/,
  "embedded raster images cannot bypass decoded-pixel limits through SVG",
);
assert.throws(
  () => assertLocalSceneObjectSvg(
    '<svg width="1" height="1"><feImage href="data:image/png;base64,AAAA"/></svg>',
  ),
  /local artwork only/,
  "SVG filter images cannot allocate an unbudgeted raster surface",
);
assert.throws(
  () => assertLocalSceneObjectSvg(
    '<svg><defs><path id="shape"/></defs><use href="external.svg#shape"/></svg>',
  ),
  /local artwork only/,
  "relative SVG references cannot load an unvalidated app resource",
);
assert.throws(
  () => assertLocalSceneObjectSvg(
    '<svg><use href="h&#116;tps://example.com/art.svg#shape"/></svg>',
  ),
  /local artwork only/,
  "XML character references cannot hide a remote SVG resource",
);
assert.doesNotThrow(
  () => assertLocalSceneObjectSvg(
    '<svg><defs><path id="shape"/><linearGradient id="paint"/></defs><use href="#shape" fill="url(#paint)"/></svg>',
  ),
  "self-contained fragment references remain compatible",
);
// Original SVG bytes are retained, so the pre-decode budget must use root
// intrinsic dimensions, not a numeric prefix or a child shape's width.
assert.deepEqual(sceneObjectSvgDimensions('<svg width="1in" height="72pt"/>'), { width: 96, height: 96 });
assert.deepEqual(sceneObjectSvgDimensions('<svg width="6pc" height="101.6Q"/>'), { width: 96, height: 96 });
assert.deepEqual(sceneObjectSvgDimensions('<svg width="2.54cm" height="25.4mm"/>'), { width: 96, height: 96 });
assert.deepEqual(sceneObjectSvgDimensions('<svg width="+1.5e2px" height="96"/>'), { width: 150, height: 96 });
assert.deepEqual(sceneObjectSvgDimensions('<svg width="96" viewBox="0 0 2 1"><rect width="9000" height="9000"/></svg>'), { width: 96, height: 48 });
assert.deepEqual(sceneObjectSvgDimensions('<svg viewBox="0 0 96 120"><rect width="8" height="9"/></svg>'), { width: 96, height: 120 });
assert.deepEqual(sceneObjectSvgDimensions('<!-- <svg width="1" height="1"> --><svg viewBox="0 0 96 120"/>'), { width: 96, height: 120 });
assert.throws(() => validateSceneObjectImageDimensions(sceneObjectSvgDimensions('<svg width="100cm" height="100cm"/>')), /2048 px or 4 megapixel/);
for (const markup of [
  '<svg width="100%" height="100%" viewBox="0 0 96 120"/>',
  '<svg width="1em" height="12"/>', '<svg width="100junk" height="12"/>',
  '<svg width="1e99px" height="1e999px"/>', '<svg width="0" height="12"/>',
  '<svg WIDTH="1" HEIGHT="1"/>', '<svg viewbox="0 0 1 1"/>',
  '<svg width="12" height="12" style="width:100cm"/>',
  '<svg width="12" height="12"><style>svg { width: 100cm }</style></svg>',
  '<svg width="12" height="12"><style>svg { w/**/idth: 100cm }</style></svg>',
  '<svg width="12" height="12"><style>svg { \\77 idth: 100cm }</style></svg>',
  '<svg width="12" height="12" style="&#119;idth:100cm"/>',
  '<svg width="12" height="12"><animate attributeName="width" to="100cm"/></svg>',
  '<svg viewBox="0 0 NaN 12"/>', '<svg viewBox="0 0 -1 12"/>', '<svg viewBox="0 0 0x10 12"/>',
  '<svg width="12" width="9000" height="12"/>',
  '<!DOCTYPE svg [<!ENTITY wide "9000">]><svg width="&wide;" height="12"/>',
]) assert.throws(() => sceneObjectSvgDimensions(markup), /fixed width and height or a viewBox/);
console.log('pictures in projects from before ok');
