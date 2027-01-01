// Several computers change one project at once, over lines that are slow and break. When it is quiet, all show the same.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import type { ProjectAction, ProjectState } from '../types';
import { readEdit } from '../runtime/live/readEdit';
import { createGuideProject } from '../utils/guideFigures';
import { holdsPicture } from '../utils/holdsPicture';
import { mechanismOutputBindings } from '../utils/mechanismBindings';
import { withPerson } from '../utils/people';
import { applyProjectAction, createDefaultMechanism, createDefaultSceneObject, createEmptyProject, migrateProjectSnapshot } from '../utils/project';
import { editsBetween, repaired, same, thingEdits, thingsOf, withEdits } from '../utils/sharedEdits';
import { createLiveWorld, differences, seeded, type LiveComputer } from './fixtures/liveDevices';

const looseIn = (project: ProjectState) => project.mechanisms.filter(mechanism => mechanismOutputBindings(mechanism)
    .some(({ pathId, targetPartId, targetSceneObjectId }) => !project.paths[pathId] || (targetPartId && !project.parts[targetPartId]) || (targetSceneObjectId && !project.sceneObjects[targetSceneObjectId]))
    || (mechanism.targetPartId && !project.parts[mechanism.targetPartId]) || (mechanism.targetPathId && !project.paths[mechanism.targetPathId])).length
    + Object.values(project.paths).filter(({ partId, sceneObjectId }) => sceneObjectId ? !project.sceneObjects[sceneObjectId] : !project.parts[partId]).length
    + Object.values(project.parts).filter(({ anchorJointId }) => project.skeleton?.rootJointIds.length && !project.skeleton.joints[anchorJointId]).length;

// A new field of the project needs its place in utils/sharedEdits.ts, or to be named here as one's own.
type Own = 'version' | 'revision' | 'selectedPartId' | 'selectedPathId' | 'selectedMechanismId' | 'selectedSceneObjectId' | 'processing' | 'lastExport' | 'lastFoundryExport';
{
    const guide = createGuideProject('stepping-tiger'), object = createDefaultSceneObject('star');
    const full: ProjectState & Required<Omit<ProjectState, Own>> = {
        ...guide, sceneObjects: { [object.id]: object }, sceneObjectOrder: [object.id], pathOrder: Object.keys(guide.paths),
        motionTimeline: { durationMs: 4000 },
        characterPackage: { id: 'package' } as Required<ProjectState>['characterPackage']
    };
    const copy = withEdits(createEmptyProject(), thingEdits(new Map(), thingsOf(full)));
    const own: Record<Own, true> = { version: true, revision: true, selectedPartId: true, selectedPathId: true, selectedMechanismId: true, selectedSceneObjectId: true, processing: true, lastExport: true, lastFoundryExport: true };
    (Object.keys(full) as (keyof ProjectState)[]).filter(key => !(key in own) && key !== 'metadata' && key !== 'settings').forEach(key => assert(same(copy[key], full[key]), `the others get ${key}`));
}

// The pictures of a project from before 0.0.34 get to the others too.
{
    const old = migrateProjectSnapshot(JSON.parse(readFileSync('tests/fixtures/pictures-from-files.motioncraft', 'utf8')).project);
    const copy = withEdits(createEmptyProject(), thingEdits(new Map(), thingsOf(old)).flatMap(edit => readEdit(JSON.parse(JSON.stringify(edit))) ?? []));
    assert(holdsPicture(old) && holdsPicture(copy));
    assert.deepEqual(differences(old, copy), []);
}

// Change person changes many pieces at once, and is an edit like any other.
{
    const before = createGuideProject('waving-arm'), after = withPerson(before, 'headscarf');
    const edits = editsBetween(before, after).flatMap(edit => readEdit(JSON.parse(JSON.stringify(edit))) ?? []);
    assert(edits.length > 10);
    assert.deepEqual(differences(after, withEdits(before, edits)), []);
}

const actionFor = (project: ProjectState, roll: () => number, own: string): ProjectAction => {
    const pick = <T,>(list: readonly T[]) => list[Math.floor(roll() * list.length)];
    const id = Math.floor(roll() * 1e6);
    const part = pick(Object.values(project.parts)), path = pick(Object.values(project.paths)), mechanism = pick(project.mechanisms);
    const joint = pick(Object.values(project.skeleton?.joints ?? {})), object = pick(Object.values(project.sceneObjects));
    const choices: (ProjectAction | undefined)[] = [
        part && { type: 'update_part', partId: part.id, updates: { transform: { ...part.transform, x: part.transform.x + Math.round(roll() * 40) } } },
        part && { type: 'update_part', partId: part.id, updates: { textureUrl: `data:image/png;base64,${own}${id}` } },
        part && { type: 'reorder_part', partId: part.id, direction: roll() < 0.5 ? -1 : 1 },
        part && { type: 'upsert_part', part: { ...part, id: `copy-${own}-${id}` } },
        Object.keys(project.parts).length > 5 ? { type: 'delete_part', partId: part.id } : undefined,
        path && { type: 'upsert_path', path: { ...path, points: path.points.map(({ x, y }) => ({ x: x + 1, y: y - 1 })) } },
        path && { type: 'upsert_path', path: { ...path, id: `path-${own}-${id}` } },
        Object.keys(project.paths).length > 1 ? { type: 'delete_path', pathId: path.id } : undefined,
        { type: 'upsert_mechanism', mechanism: { ...createDefaultMechanism(pick(['4bar', 'gear', 'cam', 'gear_linkage'] as const), `mech-${own}-${id}`), ...(path && { targetPathId: path.id, targetPartId: path.partId || undefined, targetSceneObjectId: path.sceneObjectId }) } },
        mechanism && { type: 'upsert_mechanism', mechanism: { ...mechanism, anchorX: (mechanism.anchorX ?? 0) + 20 } },
        project.mechanisms.length > 1 ? { type: 'delete_mechanism', mechanismId: mechanism.id } : undefined,
        joint && { type: 'update_joint', jointId: joint.id, updates: { position: { x: joint.position.x + 2, y: joint.position.y } } },
        joint && { type: 'add_joint', joint: { ...joint, id: `joint-${own}-${id}`, name: `joint ${own}`, parentId: joint.id } },
        Object.keys(project.skeleton?.joints ?? {}).length > 8 ? { type: 'remove_joint', jointId: joint.id } : undefined,
        joint && { type: 'update_joint', jointId: joint.id, updates: { parentId: pick(Object.keys(project.skeleton!.joints)) } },
        { type: 'upsert_scene_object', object: createDefaultSceneObject(pick(['cloud', 'star'] as const), `object-${own}-${id}`) },
        object && { type: 'delete_scene_object', objectId: object.id },
        roll() < 0.2 ? { type: 'update_settings', settings: { physicalKit: { ...project.settings.physicalKit, gridPitchMm: pick([8, 20, 25.4]) } } } : undefined,
    ];
    return pick(choices.filter((action): action is ProjectAction => Boolean(action)));
};

// ---- a project is its things, and what comes from another computer is read as strictly as a file ----
{
    for (const lesson of ['waving-arm', 'stepping-tiger', 'flying-bird'] as const) {
        const project = createGuideProject(lesson);
        const things = [...thingsOf(project)].filter(([, value]) => value !== undefined).map(([key, value]) => ({ key, value: JSON.parse(JSON.stringify(value)) }));
        const again = repaired(withEdits(createEmptyProject(), things.map(edit => readEdit(edit)!)));
        assert.deepEqual(differences(project, again), [], `${lesson}: the things are the whole project`);
        assert.ok(same(again.skeleton, project.skeleton), `${lesson}: bones and hierarchy come back with the joints`);
        assert.equal(withEdits(project, editsBetween(project, project)), project);
    }
    const project = createGuideProject('waving-arm');
    const [first, second] = project.partOrder;
    const moved = applyProjectAction(project, { type: 'update_part', partId: first, updates: { name: 'Moved' } });
    const edits = editsBetween(project, moved);
    assert.deepEqual(edits.map(({ key }) => key), [`part/${first}`], 'moving a piece sends the piece, and not its picture');
    const next = withEdits(project, edits);
    assert.equal(next.parts[second], project.parts[second], 'what an edit does not name stays the same object');
    assert.equal(next.paths, project.paths);
    assert.equal(next.partOrder, project.partOrder);
    const away = applyProjectAction(project, { type: 'delete_part', partId: first });
    assert.deepEqual(differences(withEdits(withEdits(project, editsBetween(project, away)), editsBetween(away, project)), project).filter(key => !key.startsWith('order/')), [], 'a deleted piece comes back whole');

    const strange: [string, unknown][] = [
        ['part/x', { textureUrl: 'https://example.com/a.png' }], ['part.picture/x', { textureUrl: 'https://example.com/a.png' }], ['constructor', 1], ['part/__proto__', {}],
        ['setting/theme', 'dark'], ['order/part', 'abc'], ['order/other', []], ['name', 5], ['about', null], ['joint/a', { parentId: {} }], ['revision', 9],
    ];
    strange.forEach(([key, value]) => {
        const edit = readEdit({ key, value });
        assert.ok(!edit || !JSON.stringify(edit).includes('https://'), `${key} brings no address of another site`);
        assert.doesNotThrow(() => repaired(withEdits(project, edit ? [edit] : [])));
    });
    assert.equal(readEdit({ key: 'setting/theme', value: 'dark' }), undefined, 'how the app looks is nobody else’s');
}

const alike = async (computers: LiveComputer[], what: string) => {
    const [first, ...others] = computers;
    others.forEach(({ app, name }) => assert.deepEqual(differences(first.app.present, app.present), [], `${what}: ${first.name} and ${name} show the same`));
    computers.forEach(({ app, name, phase }) => {
        assert.equal(phase(), 'together', `${what}: ${name} is there`);
        assert.equal(looseIn(app.present), 0, `${what}: nothing is loose on ${name}`);
    });
};

// ---- three computers, lines of different speed, lost connections, a room that sleeps, and somebody who comes later ----
// From the 41st on, two of them are in schools that let no WebSocket through. Their requests can arrive twice, and the room
// restarts now and then.
let edits = 0, breaks = 0, bytes = 0, messages = 0, applied = 0, restarts = 0;
for (let seed = 1; seed <= 60; seed += 1) {
    const blocked = seed > 40;
    const roll = seeded(seed);
    const world = createLiveWorld(roll);
    const start = createGuideProject(seed % 2 ? 'waving-arm' : 'stepping-tiger');
    const a = world.createComputer('a', start), b = world.createComputer('b'), c = world.createComputer('c');
    if (blocked) {
        (seed % 2 ? a : b).network.webSockets = 'refused';
        c.network.webSockets = 'silent';
        [a, b, c].forEach(({ network }) => { network.twice = 0.1; });
    }
    a.session.invite();
    await world.advance(5_000);
    assert.equal(a.phase(), 'together');
    const { code } = a.session.getState();
    b.session.join(code!);
    await world.advance(5_000);
    assert.deepEqual(differences(a.app.present, b.app.present), [], `seed ${seed}: the one who joins gets the project`);
    const sentBefore = [a, b, c].reduce((sum, { network }) => sum + network.bytes, 0);
    const editsBefore = edits;
    for (let turn = 0; turn < 120; turn += 1) {
        if (turn === 40) c.session.join(code!);
        const computer = [a, b, c][Math.floor(roll() * 3)];
        const chance = roll();
        if (computer.phase() === 'together') {
            if (chance < 0.06) { computer.breakLine(roll() < 0.3); breaks += 1; }
            else if (chance < 0.12) computer.undo();
            else if (chance < 0.15) computer.redo();
            else if (chance < 0.2) computer.app.busy = !computer.app.busy;
            else { computer.do(actionFor(computer.app.present, roll, computer.name)); edits += 1; }
        }
        if (roll() < 0.02) world.rooms.sleep();
        if (blocked && roll() < 0.02) { world.rooms.restart(); restarts += 1; }
        await world.advance(roll() * 400);
    }
    [a, b, c].forEach(({ app }) => { app.busy = false; });
    // A line that ended without a word is noticed at the next sign of life.
    await world.advance(60_000);
    // Whoever was told that they are alone, while others went on too, has to choose.
    for (const computer of [a, b, c]) if (computer.phase() === 'choose') { await computer.session.choose(roll() < 0.5); await world.advance(5_000); }
    await alike([a, b, c], `seed ${seed}`);
    bytes += [a, b, c].reduce((sum, { network }) => sum + network.bytes, 0) - sentBefore;
    messages += edits - editsBefore;
    applied += a.app.applied + b.app.applied + c.app.applied;
}

// ---- a school's network that lets no WebSocket through, from the start and in the middle of a lesson ----
for (const blocked of ['refused', 'silent', 'cut'] as const) {
    const world = createLiveWorld();
    const a = world.createComputer('a', createGuideProject('waving-arm')), b = world.createComputer('b');
    const [head, arm] = a.app.present.partOrder;
    b.network.webSockets = blocked;
    a.session.invite();
    await world.advance(1_000);
    b.session.join(a.session.getState().code!);
    await world.advance(4_000);
    assert.equal(b.phase(), 'together', `${blocked}: in the room within four seconds`);
    await world.advance(60_000);
    const tried = blocked === 'cut' ? 2 : 1;
    assert.equal(b.network.tried, tried);
    b.breakLine(false);
    await world.advance(2_000);
    assert.deepEqual([b.phase(), b.network.tried], ['together', tried], `${blocked}: nobody waits for a WebSocket again in this visit`);

    a.network.webSockets = blocked;
    a.breakLine(false);
    a.do({ type: 'update_part', partId: head, updates: { name: 'From a' } });
    b.do({ type: 'update_part', partId: arm, updates: { name: 'From b' } });
    await world.advance(4_900);
    assert.deepEqual([b.app.present.parts[head].name, a.app.present.parts[arm].name], ['From a', 'From b'], `${blocked}: the lesson goes on before the student hears of it`);
    await alike([a, b], `${blocked}, both`);

    // Nobody looks at the page for long: it asks for nothing more, and the others see that it is gone. It comes back by itself.
    await world.advance(60_000);
    b.session.hide();
    b.session.rest();
    await world.advance(1_000);
    const { requests } = b.network;
    a.do({ type: 'update_part', partId: head, updates: { name: 'Meanwhile' } });
    await world.advance(600_000);
    assert.deepEqual([a.session.getState().people.length, b.network.requests - requests], [1, 0]);
    b.session.goTo({ stage: 'path' });
    b.session.wake();
    await world.advance(1_000);
    assert.equal(b.app.present.parts[head].name, 'Meanwhile');
    await alike([a, b], `${blocked}, looked at again`);
}
{
    // Six computers, three without a WebSocket, and all do something at once.
    const world = createLiveWorld();
    const six = [world.createComputer('1', createGuideProject('waving-arm')), ...['2', '3', '4', '5', '6'].map(name => world.createComputer(name))];
    six.forEach(({ network }, index) => { if (index % 2) network.webSockets = 'refused'; });
    six[0].session.invite();
    await world.advance(1_000);
    six.slice(1).forEach(({ session }) => session.join(six[0].session.getState().code!));
    await world.advance(3_000);
    const parts = six[0].app.present.partOrder;
    for (let turn = 0; turn < 25; turn += 1) {
        six.forEach((computer, index) => computer.do({ type: 'update_part', partId: parts[index], updates: { name: `${index} ${turn}` } }));
        await world.advance(200);
    }
    await world.advance(2_000);
    await alike(six, 'six computers');
    six.forEach(({ app, session }) => {
        assert.deepEqual(parts.slice(0, 6).map(id => app.present.parts[id].name), six.map((_, index) => `${index} 24`));
        assert.equal(session.getState().people.length, 6);
    });
    const seventh = world.createComputer('7');
    seventh.network.webSockets = 'refused';
    seventh.session.join(six[0].session.getState().code!);
    await world.advance(3_000);
    assert.equal(seventh.session.getState().note, 'full');
}

// ---- undo takes back only what this computer did ----
{
    const world = createLiveWorld();
    const a = world.createComputer('a', createGuideProject('waving-arm')), b = world.createComputer('b');
    a.session.invite();
    await world.advance(1_000);
    b.session.join(a.session.getState().code!);
    await world.advance(1_000);
    const [head, arm] = a.app.present.partOrder;
    a.do({ type: 'update_part', partId: head, updates: { name: 'Mine' } });
    await world.advance(1_000);
    b.do({ type: 'update_part', partId: arm, updates: { name: 'Theirs' } });
    await world.advance(1_000);
    a.undo();
    await world.advance(1_000);
    assert.notEqual(b.app.present.parts[head].name, 'Mine', 'undo goes to everybody');
    assert.equal(a.app.present.parts[arm].name, 'Theirs', 'and leaves what the other one did');
    a.redo();
    await world.advance(1_000);
    assert.equal(b.app.present.parts[head].name, 'Mine');
    await alike([a, b], 'undo');

    // The student has a piece in hand while somebody else takes it away. The later one counts.
    a.app.busy = true;
    b.do({ type: 'delete_part', partId: head });
    await world.advance(1_000);
    assert.ok(a.app.present.parts[head], 'nothing changes under a hand');
    a.do({ type: 'update_part', partId: head, updates: { transform: { ...a.app.present.parts[head].transform, x: 77 } } });
    a.app.busy = false;
    await world.advance(1_000);
    assert.equal(b.app.present.parts[head]?.transform.x, 77, 'the piece is back, where it was put');
    assert.equal(b.app.present.parts[head]?.textureUrl, a.app.present.parts[head].textureUrl, 'with its picture');
    await alike([a, b], 'a piece in hand');

    // Everybody can leave, and each has the whole project.
    b.session.leave();
    a.do({ type: 'update_part', partId: arm, updates: { name: 'Alone' } });
    await world.advance(1_000);
    assert.equal(b.phase(), 'alone');
    assert.equal(b.app.present.parts[arm].name, 'Theirs');
    assert.deepEqual(a.session.getState().people.map(({ color }) => color), ['Orange']);
    a.session.leave();
}

// ---- somebody opens something else: with nothing there yet it is for everybody, and with work there they leave ----
{
    const world = createLiveWorld();
    const a = world.createComputer('a'), b = world.createComputer('b');
    a.session.invite();
    await world.advance(1_000);
    b.session.join(a.session.getState().code!.toLowerCase());
    await world.advance(1_000);
    a.open(createGuideProject('waving-arm'));
    await world.advance(1_000);
    assert.deepEqual([a.phase(), b.phase()], ['together', 'together']);
    assert.equal(b.app.present.metadata.name, 'Waving arm');
    await alike([a, b], 'a guide for both');
    const [head, arm] = a.app.present.partOrder;
    b.do({ type: 'update_part', partId: head, updates: { name: 'Ours' } });
    a.do({ type: 'update_part', partId: arm, updates: { zIndex: 3 } });
    a.open({ ...a.app.present, revision: 0 });
    await world.advance(1_000);
    assert.deepEqual([a.phase(), a.session.getState().note, b.phase()], ['alone', 'otherProject', 'together'], 'an older file of the same project is another one');
    assert.deepEqual([b.app.present.parts[head].name, b.app.present.parts[arm].zIndex], ['Ours', 3], 'what was done last still went out');
}

// ---- the connection is lost for longer: nobody's work is lost and nothing is merged without asking ----
for (const [mine, theirs, choice] of [[false, true], [true, false], [true, true, true], [true, true, false], [false, false]] as const) {
    const world = createLiveWorld();
    const a = world.createComputer('a', createGuideProject('waving-arm')), b = world.createComputer('b');
    a.session.invite();
    await world.advance(1_000);
    b.session.join(a.session.getState().code!);
    await world.advance(1_000);
    const [head, arm, leg] = a.app.present.partOrder;
    // Made before anybody could know: it counts as made together.
    b.breakLine(false);
    b.network.offline = true;
    b.do({ type: 'update_part', partId: leg, updates: { zIndex: 7 } });
    await world.advance(10_000);
    assert.equal(b.phase(), 'lost', 'the student is told after five seconds');
    if (mine) b.do({ type: 'update_part', partId: head, updates: { name: 'Mine' } });
    if (theirs) a.do({ type: 'update_part', partId: arm, updates: { name: 'Theirs' } });
    await world.advance(120_000);
    b.network.offline = false;
    b.session.wake();
    await world.advance(5_000);
    if (choice === undefined) {
        assert.equal(b.phase(), 'together', `mine ${mine}, theirs ${theirs}: there is nothing to ask`);
        if (mine) assert.equal(a.app.present.parts[head].name, 'Mine');
        if (theirs) assert.equal(b.app.present.parts[arm].name, 'Theirs');
    } else {
        assert.equal(b.phase(), 'choose', 'both sides changed something');
        assert.equal(a.app.present.parts[head].name === 'Mine', false, 'nothing is sent before the answer');
        await b.session.choose(choice);
        await world.advance(2_000);
        assert.equal(a.app.present.parts[head].name === 'Mine', choice);
        assert.equal(b.app.present.parts[arm].name === 'Theirs', !choice);
        const [kept] = b.app.kept;
        assert.equal((choice ? kept.parts[arm] : kept.parts[head]).name, choice ? 'Theirs' : 'Mine', 'the other version is kept');
        if (choice) assert.equal(a.app.kept[0]?.parts[arm].name, 'Theirs', 'also where it was replaced');
    }
    assert.equal(a.app.present.parts[leg].zIndex, 7, 'what was made before anybody knew is sent');
    await alike([a, b], `lost: mine ${mine}, theirs ${theirs}, choice ${choice}`);
}
console.log(`shared edits ok: ${edits} edits on 3 computers in 60 projects with ${breaks} lost connections and ${restarts} restarts of a room, ${Math.round(bytes / messages)} bytes for each, ${applied} times into an app`);
