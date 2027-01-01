# Connected motion defaults

The physical part pivot and a motion chain's fixed start are different values.
A hand plate pivots at the wrist; its automatic motion starts at the shoulder
and solves shoulder → elbow → hand. Three joints form two rigid segments, not
three degrees of independent rotation.

## Starter behavior

| Selected part | Automatic start → handle | Segments |
| --- | --- | --- |
| Upper arm, lower arm, hand | Shoulder → elbow → hand | 2 |
| Upper leg, lower leg, foot | Hip → knee → foot | 2 |
| Head | Neck → head top | 1 |
| Torso | Center hip → torso | 1 |

Both sides use the same rule. Starter fold signs come from the authored rest
geometry, so beginning at the resting hand or foot does not flip a joint. Existing
imported and manually chosen fold signs remain unchanged. The torso never chooses an arbitrary arm as its
default handle. Character shows **New path defaults**. Path says which joint
**follows the path** and which **stays in place**. **Change joints** contains
manual overrides. When they differ from the defaults, **Automatic** restores those
without changing the path or physical pivots.

A press on the elbow or the knee in Path folds the limb the other way. It never
changes the start: a start below the hip would leave the thigh still, and that is
only chosen under **Change joints**. A limb that such a start makes too short for
its path still plays, and the path says **Press Automatic to move the whole limb**.

## Rules for other rigs

`utils/motionChains.ts` derives defaults from the skeleton topology, without
anatomical joint names, a fixed depth, or a separate template registry:

1. Follow the selected part's single-child branch to its end. Stop at a fork
   instead of selecting a child by insertion order.
2. Find the start of that limb after the nearest ancestor fork. A single-joint
   branch includes its parent attachment so it can rotate without detaching.
3. A locked joint on the chosen chain becomes the fixed start. A locked moving
   descendant blocks motion. Unrelated branches at the fixed start stay still.
   When another path moves the piece that holds the fixed start, the start goes along with that piece, and the limb
   bends to keep its end on its own path.
4. Valid explicit handles and starts remain authoritative. Missing legacy values
   resolve through the same rules. New paths persist the resolved pair; character
   replacement preserves manual starts and recomputes missing defaults.

An explicit start equal to the handle retains free subtree translation. If that
joint has a parent, Path displays **Use Automatic to keep joints connected**.
This manual mode is preserved for existing projects; it is not the default for
attached hands or feet. A free-standing skeleton root can translate as a whole.

## Shared pose application

Cached Path sampling and mechanism output both use the same pose application in
`utils/motion.ts`. `utils/motionSolver.ts` keeps the start fixed and segment lengths
constant. Reachable two-segment chains honor the middle joint's fold direction.
Longer chains use the authored shape with iterative solving and a geometric
fallback for degenerate poses. They do not advertise a fold toggle that the solver
does not implement.

`utils/motionPose.ts` rotates attached off-chain branches with their incoming
segment. Leaf pieces inherit the incoming segment's angle while retaining their
authored rotation offset and scale. Part transforms are derived from the canonical
rest pose after joint updates, including legacy parts without saved local pivots.
Independent limbs therefore cannot reset each other's transforms.

Unreachable targets are clamped to the chain's reachable range. The legacy
`pinTarget` option cannot stretch a rigid segment. Path and mechanism previews
show a reach correction when the remaining gap exceeds 0.5 scene units. This
tolerance controls the visible warning, not the preserved segment length.

## Verification

- `tests/motion-chains.test.ts`: all 14 starter and lesson parts, renamed and
  reordered rigs, branches, locks, explicit overrides, file round trips,
  character replacement, and independent path/binding order.
  The three available classroom lessons are sampled at 96 phases through both
  their authored paths and physical mechanisms, checking reach and every bone length.
- `tests/motion-pose.test.ts`: leaf orientation, rigid branches, authored transforms,
  missing pivots, and canonical pose composition.
- `tests/motion-solver.test.ts`: 4,851 deterministic reach cases, including zero
  links, straight/folded chains, and chains with up to 48 joints.
- `tests/automata-scene-runtime.test.ts`: protected pre-change mechanism, physics,
  path and fabrication projection hashes plus explicit pose/attachment invariants.
- `tests/browser/connected-motion.spec.ts`: new paths through ordinary controls,
  rendered mesh attachment/rotation during playback, and manual starts through
  Save/Open and Automatic reset.

The legacy cam-based head-bob lesson remains excluded from the student starter
list by the existing mechanism availability rule. Its straight lifting output
cannot follow the fixed-length neck-to-head arc. Imported legacy content now
reports that reach mismatch instead of stretching the head; this change does
not re-enable or certify the cam lesson.
