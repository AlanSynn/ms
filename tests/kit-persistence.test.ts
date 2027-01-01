import assert from 'node:assert/strict';

import type { ProjectState } from '../types';
import { isUndoableProjectAction } from '../hooks/useProjectHistory';
import { readProjectFileCandidate } from '../runtime/import/projectFileCandidate';
import { decodeVersion, encodeVersion, versionHash } from '../runtime/versions/versionCodec';
import { restoreAuthoredSettings, versionContentChanged } from '../runtime/versions/versionPolicy';
import { createVersionedProjectBlob, readPortableProjectBundle } from '../runtime/versions/versionPortable';
import type { VersionArchive } from '../runtime/versions/versionTypes';
import { createDrawableObject } from '../utils/artworkTargets';
import { buildPlanSourceDigest, createBuildPlanV1, stableBuildPlanJson } from '../utils/buildPlan';
import { createFabricationPackage } from '../utils/fabrication';
import { buildPlanCharacterPrintLayout } from '../utils/fabricationCustomParts';
import { stripsTouchFix } from '../utils/fabricationReadiness';
import { DAZZLINKS_BEAMS, LEGO_TECHNIC } from '../utils/kitCatalog';
import type { KitDefinition } from '../utils/kitDefinition';
import { KIT_PILOT_ENABLED } from '../utils/kitPilot';
import { mechanismOutputBindings } from '../utils/mechanismBindings';
import { normalizeMechanismToFabricationSet } from '../utils/mechanismReference';
import { applyProjectAction, createDefaultMechanism, createLessonProject, loadProjectSnapshot, mechanismWithGeneratedPath } from '../utils/project';
import { loadedSnapshot } from '../utils/projectAutosaveFormat';
import { NEWEST_PROJECT_VERSION, TURNED_PART_PROJECT_VERSION } from '../utils/projectFormat';
import {
    APP_STATE_VERSION,
    KIT_PROJECT_SCHEMA_VERSION,
    KIT_PROJECT_UNAVAILABLE,
    BUILD_FIELDS_PROJECT_VERSION,
    assertProjectRoundTrip,
    assertReadableProjectKit,
    serializeProject,
    serializeProjectCompact
} from '../utils/projectSerialization';
import { ownWave } from './ownWave';

const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;
// The portable envelope's own fingerprint, so tampered fixtures fail on the kit, not on integrity.
const fingerprint = (value: string) => {
    let hash = 0x811c9dc5;
    for (let index = 0; index < value.length; index += 1) hash = Math.imul(hash ^ value.charCodeAt(index), 0x01000193);
    return (hash >>> 0).toString(16).padStart(8, '0');
};
const reseal = (document: Record<string, any>) => {
    document.integrity.contentFingerprint = fingerprint(JSON.stringify(document.project));
    return document;
};
const withKit = (project: ProjectState, kit: KitDefinition | null) => applyProjectAction(project, { type: 'set_build_kit', kit });
const fileWithoutTime = (project: ProjectState) => {
    const { savedAt: _savedAt, ...document } = JSON.parse(serializeProject(project));
    return JSON.stringify(document);
};

const lesson = ownWave();
const legoProject = withKit(lesson, LEGO_TECHNIC);

// Projects without a kit keep their files, plans and digests: no buildKit key, schema 2, no kit build.
for (const project of [lesson, createLessonProject('spin-gears')]) {
    const text = serializeProject(project);
    assert.equal(JSON.parse(text).schemaVersion, APP_STATE_VERSION, 'a project without a kit saves as schema 2');
    assert(!text.includes('buildKit'), 'a project without a kit writes no kit field');
    assert(!('buildKit' in project.settings.physicalKit));
    const plan = createBuildPlanV1(project);
    assert(!('kitBuild' in plan), 'a project without a kit has no kit build');
    const explicitUndefined = {
        ...project,
        settings: { ...project.settings, physicalKit: { ...project.settings.physicalKit, buildKit: undefined } }
    };
    assert.equal(buildPlanSourceDigest(explicitUndefined), plan.sourceDigest, 'an absent kit leaves the build digest unchanged');
    assert.equal(stableBuildPlanJson(createBuildPlanV1(explicitUndefined)), stableBuildPlanJson(plan));
    assert.equal(fileWithoutTime(explicitUndefined), fileWithoutTime(project));
}

// Choosing a kit changes the parts, not the design: path fits stay, the old export does not.
const exported = applyProjectAction(lesson, { type: 'set_export', fabricationPackage: createFabricationPackage(lesson) });
assert(exported.lastExport, 'fixture has an export to invalidate');
const kitted = withKit(exported, LEGO_TECHNIC);
assert.deepEqual(kitted.settings.physicalKit.buildKit, LEGO_TECHNIC);
assert.notEqual(kitted.settings.physicalKit.buildKit, LEGO_TECHNIC, 'the project keeps its own copy of the kit');
assert.equal(kitted.mechanisms, exported.mechanisms, 'path fits and mechanisms are untouched');
assert.equal(kitted.lastExport, undefined, 'the export for the MotionCraft kit is stale once a kit is chosen');
assert.equal(kitted.revision, (exported.revision ?? 0) + 1);
assert.notEqual(buildPlanSourceDigest(kitted), buildPlanSourceDigest(exported), 'the kit is part of the build digest');
assert.equal(withKit(lesson, DAZZLINKS_BEAMS), lesson, 'an unmeasured kit is refused and the project is unchanged');
const cleared = withKit(kitted, null);
assert(!('buildKit' in cleared.settings.physicalKit), 'removing the kit leaves no kit field');
assert.equal(buildPlanSourceDigest(cleared), buildPlanSourceDigest(lesson), 'removing the kit restores the original digest');
assert(isUndoableProjectAction({ type: 'set_build_kit', kit: LEGO_TECHNIC }), 'choosing a kit can be undone');

// The width of the strips lies beside the kit, in the files of today, and goes with it.
const measured = applyProjectAction(lesson, { type: 'set_build_kit', kit: LEGO_TECHNIC, stripWidthMm: 7.4 });
const { stripWidthMm: savedWidth, buildKit: savedKit, ...otherSettings } = measured.settings.physicalKit;
assert.deepEqual([savedWidth, savedKit, otherSettings], [7.4, LEGO_TECHNIC, lesson.settings.physicalKit], 'the kit itself has no new field');
assert.equal(readProjectFileCandidate(JSON.parse(serializeProject(measured))).settings.physicalKit.stripWidthMm, 7.4, 'a file keeps it');
assert.equal(loadedSnapshot(serializeProjectCompact(measured), lesson).project?.settings.physicalKit.stripWidthMm, 7.4, 'autosave keeps it');
assert.equal(applyProjectAction(measured, { type: 'update_settings', settings: { theme: 'blueprint' } }).settings.physicalKit.stripWidthMm, 7.4);
assert.equal(applyProjectAction(measured, { type: 'set_build_kit', kit: LEGO_TECHNIC, stripWidthMm: 7.4 }), measured, 'the same kit and width change nothing');
assert.deepEqual(withKit(measured, LEGO_TECHNIC).settings.physicalKit, legoProject.settings.physicalKit, 'the same kit without a width takes it away');
assert.deepEqual(withKit(measured, null).settings.physicalKit, lesson.settings.physicalKit, 'and so does the MotionCraft kit');
assert.notEqual(buildPlanSourceDigest(measured), buildPlanSourceDigest(legoProject), 'the build is another one');
for (const [width, kept] of [[16, 16], [16.1, undefined], [0, undefined], [-7, undefined], ['7', undefined], [null, undefined]] as const) {
    const file = clone(JSON.parse(serializeProject(measured)));
    file.project.settings.physicalKit.stripWidthMm = width;
    const opened = readProjectFileCandidate(reseal(file)).settings.physicalKit;
    assert.deepEqual([opened.stripWidthMm, opened.buildKit], [kept, LEGO_TECHNIC], `a strip ${width} mm wide on holes 8 mm apart`);
    assert.equal(applyProjectAction(lesson, { type: 'set_build_kit', kit: LEGO_TECHNIC, stripWidthMm: width as number }).settings.physicalKit.stripWidthMm, kept);
}
const widthAlone = clone(JSON.parse(serializeProject(lesson)));
widthAlone.project.settings.physicalKit.stripWidthMm = 7.4;
assert(!('stripWidthMm' in readProjectFileCandidate(reseal(widthAlone)).settings.physicalKit), 'without a kit there are no strips');

// Unrelated settings changes keep the kit object, so earlier-versions sees no content change.
const themed = applyProjectAction(legoProject, { type: 'update_settings', settings: { theme: 'blueprint' } });
assert.equal(themed.settings.physicalKit.buildKit, legoProject.settings.physicalKit.buildKit, 'normalization keeps the kit object');
assert.equal(versionContentChanged(legoProject, themed), false);
assert.equal(versionContentChanged(lesson, legoProject), true, 'choosing a kit is a content change');
assert.equal(versionContentChanged(legoProject, measured), true, 'and so is the width of its strips');
assert.deepEqual(restoreAuthoredSettings(legoProject.settings, measured.settings).physicalKit, measured.settings.physicalKit, 'an earlier version brings its width back');

// Kit projects save as schema 3 and reopen with the same kit, through files, autosave and earlier versions.
const kitText = serializeProject(legoProject);
const kitDocument = JSON.parse(kitText);
assert.equal(kitDocument.schemaVersion, KIT_PROJECT_SCHEMA_VERSION, 'a kit project saves as schema 3');
assert.notEqual(kitDocument.schemaVersion, APP_STATE_VERSION, 'apps from before kits refuse the file as newer');
const reopened = readProjectFileCandidate(clone(kitDocument));
assert.deepEqual(reopened.settings.physicalKit.buildKit, LEGO_TECHNIC);
assertProjectRoundTrip(legoProject, reopened);
assert.deepEqual(loadProjectSnapshot(JSON.parse(serializeProjectCompact(legoProject))).settings.physicalKit.buildKit, LEGO_TECHNIC, 'autosave keeps the kit');
// So does a design that this kit cannot build: strips this long touch, the kit check says so, and the file stays as it is.
const longStrips = withKit(lesson, { ...LEGO_TECHNIC, holes: { made: 'ready', pitchMm: 8, strips: [15] } });
assert.deepEqual(createBuildPlanV1(longStrips).kitBuild?.blockers, [stripsTouchFix]);
assertProjectRoundTrip(longStrips, readProjectFileCandidate(JSON.parse(serializeProject(longStrips))));

const earlier = await encodeVersion(lesson);
const archive: VersionArchive = {
    schemaVersion: 1,
    lineageId: 'lineage-kit',
    entries: [{
        id: 'before-kit', lineageId: 'lineage-kit', projectId: earlier.projectId, createdAt: 1_000, committedAt: 1_001,
        status: 'committed', reason: 'manual', name: 'Before kit', description: 'Kept before choosing a kit', snapshotId: earlier.snapshotId, bytes: earlier.bytes, assetIds: earlier.assetIds
    }],
    snapshots: { [earlier.snapshotId]: earlier.snapshot },
    assets: { ...earlier.assets }
};
const versioned = JSON.parse(await (await createVersionedProjectBlob(legoProject, archive)).text());
assert.equal(versioned.schemaVersion, KIT_PROJECT_SCHEMA_VERSION, 'a kit project with earlier versions saves as schema 3');
const bundle = await readPortableProjectBundle(versioned);
assert.deepEqual(bundle.project.settings.physicalKit.buildKit, LEGO_TECHNIC);
assert.equal(bundle.history?.entries.length, 1, 'earlier versions survive a kit save');

// Stored state says version 3 as well (browser autosave, earlier versions, class saves, share links):
// apps from before kits read only versions 1 and 2, so they refuse it instead of dropping the kit.
const compactKit = JSON.parse(serializeProjectCompact(legoProject));
assert.equal(compactKit.version, KIT_PROJECT_SCHEMA_VERSION, 'a kit autosave says version 3');
assert.equal(kitDocument.project.version, KIT_PROJECT_SCHEMA_VERSION, "a kit file's project says version 3, like its envelope");
assert.equal(JSON.parse(serializeProjectCompact(lesson)).version, APP_STATE_VERSION, 'other autosaves stay version 2');
assert.equal(loadProjectSnapshot(compactKit).version, APP_STATE_VERSION, 'in memory a kit project is version 2');
const recovered = loadedSnapshot(serializeProjectCompact(legoProject), lesson);
assert(recovered.status === 'loaded' && recovered.sourceVersion === 2, 'autosave recovery opens a kit autosave');
assert.deepEqual(recovered.project.settings.physicalKit.buildKit, LEGO_TECHNIC);
const kitVersion = await encodeVersion(legoProject);
assert.equal(JSON.parse(kitVersion.snapshot).version, KIT_PROJECT_SCHEMA_VERSION, 'a kit version or class save says version 3');
assert.deepEqual((await decodeVersion(kitVersion.snapshot, kitVersion.snapshotId, kitVersion.assets)).settings.physicalKit.buildKit, LEGO_TECHNIC);
assert.equal(JSON.parse(earlier.snapshot).version, APP_STATE_VERSION, 'versions without a kit stay version 2');
const kitPreserved = await encodeVersion(legoProject, true);
assert.equal(JSON.parse(kitPreserved.snapshot).version, KIT_PROJECT_SCHEMA_VERSION, 'a current-state version says version 3 too');
assert.throws(() => readProjectFileCandidate({ ...JSON.parse(serializeProjectCompact(lesson)), version: KIT_PROJECT_SCHEMA_VERSION }), /version disagrees with its content/);

// A gear linkage whose two links differ is stored as version 4, with a kit or without: an app from before would make both as
// long as the drive link and save that. With two equal links nothing changes for it.
const gearLinkage = (outputLinkLength?: number) => mechanismWithGeneratedPath({ ...normalizeMechanismToFabricationSet({ ...createDefaultMechanism('gear_linkage', 'gears'), outputLinkLength }) });
for (const [project, oneLength] of [[lesson, APP_STATE_VERSION], [legoProject, KIT_PROJECT_SCHEMA_VERSION]] as const) {
    const withLinks = (outputLinkLength?: number): ProjectState => ({ ...project, mechanisms: [gearLinkage(outputLinkLength)] });
    const [equal, different] = [withLinks(), withLinks(240)];
    assert.deepEqual([different.mechanisms[0].couplerLength, different.mechanisms[0].outputLinkLength], [160, 240]);
    for (const [stored, version] of [[equal, oneLength], [different, BUILD_FIELDS_PROJECT_VERSION]] as const) {
        const document = JSON.parse(serializeProject(stored));
        assert.deepEqual([document.schemaVersion, document.project.version, JSON.parse(serializeProjectCompact(stored)).version], [version, version, version]);
        assert.equal(JSON.parse((await encodeVersion(stored)).snapshot).version, version, 'earlier versions and class saves say it too');
        const autosaved = loadedSnapshot(serializeProjectCompact(stored), lesson);
        assert(autosaved.status === 'loaded' && autosaved.sourceVersion === 2);
        for (const { mechanisms: [{ outputLinkLength }] } of [readProjectFileCandidate(document), autosaved.project])
            assert.equal(outputLinkLength, stored.mechanisms[0].outputLinkLength);
        for (const other of [APP_STATE_VERSION, KIT_PROJECT_SCHEMA_VERSION, BUILD_FIELDS_PROJECT_VERSION].filter(one => one !== version))
            assert.throws(() => readProjectFileCandidate({ ...document, schemaVersion: other }), /version disagrees with its content/);
    }
}
// A part in a hole of its own is stored as version 4: an app from before would hang it on another place. Two parts at joints are not.
// In a hole of the output link it is version 5: the apps that know the other holes do not know that one.
const secondAt = (portId: string): ProjectState => {
    const [mechanism] = lesson.mechanisms;
    const path = { ...lesson.paths[mechanism.targetPathId!], id: 'second', partId: 'left_foot_part', targetAnchorJointId: 'left_foot', chainRootJointId: undefined };
    const outputs = [...mechanismOutputBindings(mechanism), { id: 'second', portId, outputTraceId: portId, pathId: path.id, enabled: true }];
    return { ...lesson, paths: { ...lesson.paths, second: path }, mechanisms: [{ ...mechanism, outputs }] };
};
for (const [portId, version] of [['B', APP_STATE_VERSION], ['E1', BUILD_FIELDS_PROJECT_VERSION], ['D2', TURNED_PART_PROJECT_VERSION]] as const) {
    const document = JSON.parse(serializeProject(secondAt(portId)));
    assert.equal(document.schemaVersion, version);
    assert.equal(mechanismOutputBindings(readProjectFileCandidate(document).mechanisms[0])[1].portId, portId, 'and the part is in the same place again');
}
// An object on two fasteners turns with its link. An app from before would show and build it as one that does not.
for (const fasteners of [undefined, 2] as const) {
    const stored = applyProjectAction(lesson, { type: 'upsert_scene_object', object: { ...createDrawableObject('fish'), fasteners } });
    const document = JSON.parse(serializeProject(stored));
    assert.equal(document.schemaVersion, fasteners ? BUILD_FIELDS_PROJECT_VERSION : APP_STATE_VERSION);
    assert.equal(readProjectFileCandidate(document).sceneObjects.fish.fasteners, fasteners);
}
assert.equal(NEWEST_PROJECT_VERSION, TURNED_PART_PROJECT_VERSION, 'a release says it, so that a computer with an earlier one fetches it before it opens such a file');
assert.throws(() => readProjectFileCandidate({ ...JSON.parse(serializeProjectCompact(lesson)), version: BUILD_FIELDS_PROJECT_VERSION }), /version disagrees with its content/);

// The version must agree with the content, and a kit must be usable, or the file is refused.
assert.throws(() => readProjectFileCandidate({ ...clone(kitDocument), schemaVersion: APP_STATE_VERSION }), /version disagrees with its content/);
assert.throws(() => readProjectFileCandidate({ ...JSON.parse(serializeProject(lesson)), schemaVersion: KIT_PROJECT_SCHEMA_VERSION }), /version disagrees with its content/);
assert.throws(() => readProjectFileCandidate({ ...clone(kitDocument), schemaVersion: 6 }), /newer MotionCraft version/);
const unmeasured = clone(kitDocument);
unmeasured.project.settings.physicalKit.buildKit.holes.pitchMm = 0;
assert.throws(() => readProjectFileCandidate(reseal(unmeasured)), /kit cannot be used\. Fix: measure the hole spacing\. The original project is unchanged\./);
// Opening a file, an earlier version or a class save reads the kit in full (projectKitReader.ts); the
// startup reader above checks the kit's envelope and hole spacing only, so the startup bundle holds no kit reader.
const unknownField = clone(kitDocument);
unknownField.project.settings.physicalKit.buildKit.motor = true;
await assert.rejects(readPortableProjectBundle(reseal(unknownField)), /kit cannot be used\. Fix: unknown kit field motor/);
const rawUnknownField = JSON.parse(serializeProjectCompact(legoProject));
rawUnknownField.settings.physicalKit.buildKit.motor = true;
await assert.rejects(readPortableProjectBundle(rawUnknownField), /kit cannot be used\. Fix: unknown kit field motor/, 'a raw project file is read in full too');
const classSave = JSON.stringify(rawUnknownField);
await assert.rejects(decodeVersion(classSave, await versionHash(classSave), {}), /kit cannot be used\. Fix: unknown kit field motor/, 'a version or class save is read in full');
const newerKit = clone(kitDocument);
newerKit.project.settings.physicalKit.buildKit.version = 2;
assert.throws(() => readProjectFileCandidate(reseal(newerKit)), /kit cannot be used\. Fix: this kit was made by a newer MotionCraft/);
const rawUnmeasured = JSON.parse(serializeProjectCompact(legoProject));
rawUnmeasured.settings.physicalKit.buildKit.holes.pitchMm = 0;
assert.throws(() => readProjectFileCandidate(rawUnmeasured), /kit cannot be used/, 'a raw project file is checked too');
assert.throws(() => loadProjectSnapshot(rawUnmeasured), /kit cannot be used/, 'loading a raw snapshot refuses an unusable kit instead of dropping it');

// A build without the kit pilot refuses kit projects, files and autosaves alike; other projects open as before.
assert(KIT_PILOT_ENABLED, 'unit tests run with the kit pilot on');
assert.throws(() => assertReadableProjectKit(kitDocument.project, false), (error: Error) => error.message === KIT_PROJECT_UNAVAILABLE);
assert.throws(() => assertReadableProjectKit(JSON.parse(serializeProjectCompact(legoProject)), false), (error: Error) => error.message === KIT_PROJECT_UNAVAILABLE);
assert.doesNotThrow(() => assertReadableProjectKit(JSON.parse(serializeProject(lesson)).project, false), 'a project without a kit opens without the pilot');

// The build plan carries the kit build for kit projects, character cut sheets included.
const plan = createBuildPlanV1(legoProject);
assert.equal(plan.kitBuild?.kit.id, LEGO_TECHNIC.id);
assert.deepEqual(plan.kitBuild?.blockers, []);
assert(plan.kitBuild?.steps.length, 'a buildable kit project has kit steps');
assert.equal(createBuildPlanV1(legoProject, { scope: 'character' }).kitBuild?.scale, 0.4, 'character cut sheets carry the kit scale');
// Character outlines match the Build PDF: the character plan pins the torso to the same ground-beam holes.
const characterPlan = createBuildPlanV1(legoProject, { scope: 'character' });
const pinsOf = (build: typeof plan.kitBuild) => (build?.characterPins ?? []).map(pin => [pin.partName, pin.groundHole, pin.xMm, pin.yMm]);
assert.deepEqual(pinsOf(characterPlan.kitBuild), pinsOf(plan.kitBuild), 'the character plan carries the ground-beam pins');
assert.deepEqual(pinsOf(characterPlan.kitBuild).map(pin => pin.slice(0, 2)), [['Torso', 6], ['Torso', 7]]);
const holesOf = (buildPlan: typeof plan) => buildPlanCharacterPrintLayout(buildPlan).parts.find(part => part.part.name === 'Torso')?.holeMm.length;
assert.equal(holesOf(characterPlan), holesOf(plan), 'the character outlines punch the torso where the Build PDF does');
// Its digest follows the mechanism the pins come from, for kit projects only.
const movedGround = withKit({ ...lesson, mechanisms: lesson.mechanisms.map(mechanism => ({ ...mechanism, anchorY: (mechanism.anchorY ?? 0) + 40 })) }, LEGO_TECHNIC);
assert.notEqual(buildPlanSourceDigest(movedGround, 'character'), buildPlanSourceDigest(legoProject, 'character'), 'a kit project\'s character digest covers its mechanism');
const movedPlain = { ...lesson, mechanisms: lesson.mechanisms.map(mechanism => ({ ...mechanism, anchorY: (mechanism.anchorY ?? 0) + 40 })) };
assert.equal(buildPlanSourceDigest(movedPlain, 'character'), buildPlanSourceDigest(lesson, 'character'), 'without a kit the character digest ignores mechanisms');
assert.equal(stableBuildPlanJson(createBuildPlanV1(legoProject)), stableBuildPlanJson(plan), 'the kit build is deterministic');

console.log('kit persistence ok: schema 2 files unchanged, kit projects save and store as version 3, two different links as version 4, a part in a hole of its own as version 5, mismatched or unusable kits refused');
