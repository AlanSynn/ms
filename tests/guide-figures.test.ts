import assert from 'node:assert/strict';
import type { Point, ProjectState } from '../types';
import { characterFabricationHoles } from '../utils/characterFabricationHoles';
import { SCENE_PX_PER_MM } from '../utils/coordinates';
import { validateForFabrication } from '../utils/fabricationValidation';
import { createGuideProject } from '../utils/guideFigures';
import { createLessonProject } from '../utils/project';

/** Children cut the tiger and the elephant from cardboard with scissors, and join them with pins. */

const mm = (px: number) => px / SCENE_PX_PER_MM;
const apart = (a: Point, b: Point) => mm(Math.hypot(a.x - b.x, a.y - b.y));
const corner = (before: Point, at: Point, after: Point) => {
    const turn = Math.atan2(before.y - at.y, before.x - at.x) - Math.atan2(after.y - at.y, after.x - at.x);
    return (turn * 180 / Math.PI + 720) % 360;
};
const toEdge = (point: Point, a: Point, b: Point) => {
    const along = ((point.x - a.x) * (b.x - a.x) + (point.y - a.y) * (b.y - a.y)) / ((b.x - a.x) ** 2 + (b.y - a.y) ** 2);
    const at = Math.max(0, Math.min(1, along));
    return apart(point, { x: a.x + at * (b.x - a.x), y: a.y + at * (b.y - a.y) });
};
/** The narrowest place between the two ends of a piece: the shortest line straight through it from the middle of an edge. */
const narrowest = (outline: readonly Point[]) => Math.min(...outline.map((a, index) => {
    const b = outline[(index + 1) % outline.length];
    const middle = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    const length = Math.hypot(b.x - a.x, b.y - a.y);
    const inward = { x: -(b.y - a.y) / length, y: (b.x - a.x) / length };
    const hits = outline.flatMap((c, other) => {
        const d = outline[(other + 1) % outline.length];
        const cross = inward.x * (d.y - c.y) - inward.y * (d.x - c.x);
        if (other === index || Math.abs(cross) < 1e-9) return [];
        const far = ((c.x - middle.x) * (d.y - c.y) - (c.y - middle.y) * (d.x - c.x)) / cross;
        const along = ((c.x - middle.x) * inward.y - (c.y - middle.y) * inward.x) / cross;
        return along >= 0 && along <= 1 && Math.abs(far) > 1e-6 ? [Math.abs(far)] : [];
    });
    return mm(Math.min(...hits));
}));
const shape = (project: ProjectState, id: string) => project.parts[id].contourPoints!.map(({ x, y }) => [x.toFixed(3), y.toFixed(3)]);

for (const [id, pieces] of [['stepping-tiger', 13], ['elephant-trunk', 14]] as const) {
    const project = createGuideProject(id);
    assert.equal(project.partOrder.length, pieces);
    assert.deepEqual(validateForFabrication(project), { ...validateForFabrication(project), errors: [], warnings: [] });

    const holes = characterFabricationHoles(project);
    for (const partId of project.partOrder) {
        const outline = project.parts[partId].contourPoints!;
        const area = outline.reduce((sum, { x, y }, index) => sum + x * outline[(index + 1) % outline.length].y - outline[(index + 1) % outline.length].x * y, 0);
        outline.forEach((at, index) => {
            const [before, after] = [outline.at(index - 1)!, outline[(index + 1) % outline.length]];
            const inside = area > 0 ? corner(before, at, after) : corner(after, at, before);
            assert(360 - inside >= 110, `${partId}: a notch at corner ${index} is ${(360 - inside).toFixed(0)} degrees wide`);
            assert(apart(at, after) >= 8, `${partId}: edge ${index} is ${apart(at, after).toFixed(1)} mm long`);
        });
        // The ears of the tiger are the only thing under 18 mm.
        assert(narrowest(outline) >= (partId === 'head' ? 15 : 18), `${partId}: ${narrowest(outline).toFixed(1)} mm wide at its narrowest place`);
        const own = [...new Map((holes.get(partId) ?? []).map(({ center }) => [`${center.x.toFixed(1)} ${center.y.toFixed(1)}`, center])).values()];
        assert(own.length, `${partId}: a pin holds it`);
        own.forEach((hole, index) => {
            const edge = Math.min(...outline.map((a, side) => toEdge(hole, a, outline[(side + 1) % outline.length])));
            assert(edge >= 6.5, `${partId}: ${edge.toFixed(1)} mm from a hole to the edge`);
            for (const other of own.slice(index + 1)) assert(apart(hole, other) >= 9, `${partId}: two holes ${apart(hole, other).toFixed(1)} mm apart`);
        });
    }

    // One pattern for legs of one kind.
    const legs = id === 'elephant-trunk' ? [['far_front', 'near_front', 'far_back', 'near_back']] : [['far_front', 'near_front'], ['far_back', 'near_back']];
    for (const [first, ...others] of legs) for (const other of others) for (const half of ['upper', 'lower']) {
        assert.deepEqual(shape(project, `${other}_${half}`), shape(project, `${first}_${half}`));
    }

    // The body has a hole for each limb that hangs on it, so that a student can move any of them.
    const { joints, hierarchy } = project.skeleton!;
    const inBody = new Set(holes.get('torso')!.map(({ jointId }) => jointId));
    for (const joint of hierarchy.torso) assert(inBody.has(joint), `${id}: ${joints[joint].name} is on the body`);
    for (const joint of hierarchy.torso.filter(joint => /_(top|base)$/.test(joint))) assert.equal(hierarchy[hierarchy[joint][0]].length, 1, `${id}: ${joints[joint].name} folds`);
}

assert.throws(() => createLessonProject('stepping-tiger'), /No figure/);
console.log('guide figures ok');
