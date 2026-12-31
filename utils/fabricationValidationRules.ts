import type { FabricationIssue, MechanismConfig, PhysicalKitSettings, Point, ProjectState } from '../types';
import { gearTrainCenters, gearTrainPitchCenterDistance, gearTrainResolvedCenterDistance, gearTrainPitchRadii } from './kinematics';
import { boardToScene, SCENE_PX_PER_MM, sceneToBoardRaw, sceneBoundsForSheet } from './coordinates';
import { fabricationGearHoleDistancesMm, fabricationGearHoleKeepsCard, fabricationGearOutputHole, fabricationGearSpecForPitchRadius } from './fabricationContract';
import { fabricationPitchMmForMechanism, mechanismForSpacing, normalizeGearLinkageToReference, referenceRecipeForType, referenceSupportWarning } from './mechanismReference';
import { mechanismBindingWarnings } from './motion';
import { FIT_MOTION_FIRST, isPathFirst, NOTHING_FITS } from './pathTargets';
import { mechanismOutputBindings, mechanismWithOutputBindings, resolvedMechanismOutputBindings } from './mechanismBindings';
import { offBoardFixedAssemblyCoordinatesForMechanism } from './boardHoleConstraints';
import { closePhysicalValue, closeToFabricationLinkage, motionFix, sampleFeasibleRange, stripsTouchFix } from './fabricationReadiness';
import { characterFabricationOutlineIssues, cuttableObjectHasOutline } from './fabricationOutlineIssues';
import { mechanismsInUse } from './characterOnMechanism';
import { cutObjects } from './objectOnMechanism';
import { characterPinPlan } from './characterPinPlan';
import { FIT_AGAIN, OTHER_HOLE, OTHER_PART } from './severalParts';

/**
 * A kit build's check of one mechanism (kitDesignCheck.kitCheckForMechanism). It is passed
 * in, not imported, so the startup bundle can hold these rules and load the kit check on demand.
 */
export type KitMechanismCheck = (mechanism: MechanismConfig, physicalKit: PhysicalKitSettings) => { blockers: string[] };

/**
 * What the mechanisms move into each other (collidingParts.collisionIssues), passed in for the same reason. It turns every mechanism,
 * and only the steps after Design ask for it.
 */
export type CollisionCheck = (project: ProjectState) => FabricationIssue[];

export const kitOneMechanismFix = 'Fix: build one mechanism at a time';
/** A kit project's blocker until its kit check has loaded; it never stands in for the check. */
export const kitCheckPendingFix = 'Checking kit';

/** The links never meet. Views show them apart, and nothing can be built. */
export const NO_MOTION = 'No motion.';

export const validateMechanismPreviewReadiness = (mechanism: MechanismConfig, physicalKit: PhysicalKitSettings): string[] => {
    const errors = [referenceSupportWarning(mechanism.type)].filter((error): error is string => Boolean(error));
    const recipe = referenceRecipeForType(mechanism.type);
    if (!recipe.exportReady) errors.push(recipe.reason ?? 'not fabrication-ready.');

    const physicalNumbers = [
        mechanism.crankLength,
        mechanism.couplerLength,
        mechanism.groundLength,
        mechanism.rockerLength,
        mechanism.sliderOffset,
        mechanism.couplerPointDist,
        mechanism.couplerPointAngle
    ];
    if (mechanism.type === '5bar' || mechanism.type === '6bar' || mechanism.type === 'piston') physicalNumbers.push(mechanism.rodLength ?? Number.NaN);
    if (mechanism.type === 'gear' || mechanism.type === 'gear_linkage' || mechanism.type === 'planetary_gear') physicalNumbers.push(mechanism.gearRatio ?? Number.NaN, mechanism.speed2 ?? Number.NaN);
    if (!physicalNumbers.every(Number.isFinite)) errors.push('bad dimension.');
    if ((mechanism.type === 'gear' || mechanism.type === 'gear_linkage' || mechanism.type === 'planetary_gear') && (mechanism.gearRatio ?? 0) === 0) errors.push('gear ratio 0.');

    if (mechanism.type === '4bar') {
        const pitchMm = fabricationPitchMmForMechanism(mechanism);
        const lengthsAreFabricationSnapped =
            closeToFabricationLinkage(mechanism.crankLength, pitchMm) &&
            closeToFabricationLinkage(mechanism.couplerLength, pitchMm) &&
            closeToFabricationLinkage(mechanism.rockerLength, pitchMm);
        if (!lengthsAreFabricationSnapped) errors.push('snap four-bar linkage lengths.');
    }

    if (mechanism.type === 'gear') {
        const pitchSpan = gearTrainPitchCenterDistance(mechanism);
        const resolvedSpan = gearTrainResolvedCenterDistance(mechanism);
        if (!closePhysicalValue(Math.abs(mechanism.groundLength), pitchSpan) || !closePhysicalValue(resolvedSpan, pitchSpan)) {
            errors.push('snap gear pitch.');
        }
    }
    // Of two gears with nothing between them, `gearOutputFix` says all there is to say.
    if (mechanism.type === 'gear_linkage' && gearTrainPitchRadii(mechanism).length > 2) {
        if (!closePhysicalValue(Math.abs(mechanism.groundLength), gearTrainPitchCenterDistance(mechanism))) errors.push('snap gear pitch.');
    }
    if (mechanism.type === 'planetary_gear') {
        const expectedCarrier = Math.abs(mechanism.crankLength) + Math.abs(mechanism.rockerLength);
        if (!closePhysicalValue(Math.abs(mechanism.groundLength), expectedCarrier)) errors.push('planetary carrier radius must equal sun plus planet.');
    }

    const range = sampleFeasibleRange(mechanism, physicalKit);
    // Strips of a kit that touch all the way round are drawn, so that a student sees what the kit check says about them.
    if (range.warning?.startsWith('No motion') && !range.stripsTouch) errors.push(NO_MOTION);
    return [...new Set(errors.filter(Boolean))];
};

/**
 * What a student has to change about the gears. The end gears of a gear linkage turn together only when other gears join them. A
 * gear moves a part or a link that is fastened in one of its holes, and the gear with 8 teeth has none. Gears cut from card for a
 * board with a small hole spacing keep too little card around the outer holes, and the one with 8 teeth around its axle.
 */
export const gearOutputFix = (mechanism: MechanismConfig, { buildKit }: Pick<PhysicalKitSettings, 'buildKit'>): string | undefined => {
    if (mechanism.type !== 'gear' && mechanism.type !== 'gear_linkage') return undefined;
    // A gear crank moves as the one that is built.
    const built = mechanism.type === 'gear' ? mechanism : normalizeGearLinkageToReference(mechanism);
    const gears = gearTrainPitchRadii(built).map(radius => fabricationGearSpecForPitchRadius(radius / SCENE_PX_PER_MM, fabricationPitchMmForMechanism(mechanism)));
    if (mechanism.type === 'gear_linkage' && gears.length < 3) return 'Fix: add idler gears between the two gears.';
    const [drive, output] = [gears[0], gears.at(-1)!];
    const keepsCard = (gear: typeof drive, distanceMm: number) => Boolean(buildKit) || fabricationGearHoleKeepsCard(gear, distanceMm);
    const holds = (gear: typeof drive, distance: number) => {
        const hole = fabricationGearOutputHole(gear, distance / SCENE_PX_PER_MM);
        return Boolean(hole && keepsCard(gear, Math.hypot(hole.x, hole.y)));
    };
    if (!gears.every(gear => keepsCard(gear, 0))) return 'Fix: use larger gears.';
    if (mechanism.type === 'gear_linkage')
        return [drive, output].every(gear => holds(gear, built.couplerPointDist)) ? undefined : 'Fix: use larger gears.';
    const ports = mechanismOutputBindings(mechanism).filter(binding => binding.enabled).map(({ portId }) => portId);
    if (ports.includes('C') && !holds(output, built.couplerPointDist))
        return fabricationGearHoleDistancesMm(output).some(distance => keepsCard(output, distance))
            ? 'Fix: choose another output hole.' : 'Fix: use a larger output gear.';
    // The drive gear moves a part with its outermost hole, which has as little card around it in every gear.
    if (ports.includes('B') && !holds(drive, 0)) return drive.attachmentHoleCentersMm.length ? NOTHING_FITS : 'Fix: use a larger drive gear.';
    return undefined;
};

export type MechanismBoardPlacementIssue = {
    message: string;
    recoveryAction: string;
};

const BOARD_GRID_EPSILON_PX = 0.01;

/** Where the board holds a mechanism as it moves on the screen: both ground pivots of a four-bar, or each gear. */
export const fixedPins = (mechanism: MechanismConfig): Point[] => {
    const anchor = { x: mechanism.anchorX ?? 0, y: mechanism.anchorY ?? 0 };
    if (mechanism.type === '4bar') {
        const angle = (mechanism.groundAngle ?? 0) * Math.PI / 180;
        return [anchor, { x: anchor.x + mechanism.groundLength * Math.cos(angle), y: anchor.y + mechanism.groundLength * Math.sin(angle) }];
    }
    return mechanism.type === 'gear' || mechanism.type === 'gear_linkage' ? gearTrainCenters(mechanism) : [anchor];
};

/**
 * Board placement is an export invariant, independent of the optional
 * fabrication-ready tuning mode. Keep this focused on placement so Design and
 * import workers can validate a fitted mechanism without requiring a target.
 */
export const mechanismBoardPlacementIssues = (
    project: ProjectState,
    mechanism: MechanismConfig,
): MechanismBoardPlacementIssue[] => {
    if (!Number.isFinite(mechanism.anchorX) || !Number.isFinite(mechanism.anchorY)) {
        return [{ message: 'missing board anchor.', recoveryAction: 'Drag to board' }];
    }

    const kit = project.settings.physicalKit;
    const board = sceneToBoardRaw(
        { x: mechanism.anchorX!, y: mechanism.anchorY! },
        kit,
    );
    // An older file can have a mechanism made for another hole spacing. Fit motion makes it for this board and puts it into holes.
    const forThisBoard = mechanismForSpacing(mechanism, kit.gridPitchMm) === mechanism;
    const misplaced = (message: string, recoveryAction: string): MechanismBoardPlacementIssue[] =>
        [forThisBoard ? { message, recoveryAction } : { message: FIT_MOTION_FIRST, recoveryAction: 'Fit motion' }];
    if (!board.valid) return misplaced(`off board at ${board.label}.`, 'Move onto board');

    for (const pin of fixedPins(mechanism)) {
        const { col, row, label } = sceneToBoardRaw(pin, kit);
        const hole = boardToScene(col, row, kit);
        if (Math.hypot(hole.x - pin.x, hole.y - pin.y) > BOARD_GRID_EPSILON_PX) {
            return misplaced(`pin off grid at ${label}.`, 'Fit motion');
        }
    }

    const offBoardHoles = offBoardFixedAssemblyCoordinatesForMechanism(mechanism, board.label, kit);
    if (offBoardHoles.length) {
        return misplaced(`assembly holes off board near ${offBoardHoles.join(', ')}.`, 'Move inward');
    }

    return [];
};

export const mechanismBoardPlacementErrors = (
    project: ProjectState,
    mechanism: MechanismConfig,
) => mechanismBoardPlacementIssues(project, mechanism).map(
    (issue) => `${mechanism.id}: ${issue.message}`,
);

/** The still parts of the character that have no free holes for their pins. A pin where a link passes stops the mechanism. */
export const jammedPartIssues = (project: ProjectState) => characterPinPlan(project).jammed
    .map(({ id, name }) => ({ partId: id, message: `Fix: move the mechanism away from ${name}.` }));

const checkFabricationRules = (project: ProjectState, kitCheck: KitMechanismCheck | undefined, collisionCheck: CollisionCheck | undefined) => {
    const warnings: string[] = [];
    const errors: string[] = [];
    const issues: FabricationIssue[] = [];
    const add = (severity: FabricationIssue['severity'], message: string, extra: Partial<FabricationIssue> = {}) => {
        const target = severity === 'error' ? errors : warnings;
        if (target.includes(message)) return;
        issues.push({ severity, message, recoveryStage: severity === 'error' ? 'design' : 'blueprint', recoveryAction: 'Review item', ...extra });
        target.push(message);
    };
    const sheet = sceneBoundsForSheet(project.settings.physicalKit);
    const fabricationSeverity: FabricationIssue['severity'] = project.settings.fabricationReadyMode ? 'error' : 'warning';
    const insideSheet = (p: { x: number; y: number }) => p.x >= sheet.x && p.x <= sheet.x + sheet.width && p.y >= sheet.y && p.y <= sheet.y + sheet.height;
    const visibleCuttableObjects = cutObjects(project);
    const visibleCharacterParts = project.partOrder.some(id => project.parts[id]?.visible !== false && Boolean(project.parts[id]));
    if (!visibleCharacterParts && !visibleCuttableObjects.length) add('error', 'No cuttable pieces.', { recoveryStage: 'character', recoveryAction: 'Draw an object' });
    for (const object of visibleCuttableObjects) {
        if (!cuttableObjectHasOutline(object)) add('error', `${object.name}: Fix shape before printing.`, { recoveryStage: 'character', recoveryAction: 'Change shape' });
    }
    const activeMechanisms = mechanismsInUse(project);
    const bindingWarnings = mechanismBindingWarnings(project, activeMechanisms);
    // An outside kit builds one mechanism on one ground beam (kitBuildForPlan); more needs a frame the pilot does not design.
    const buildKit = project.settings.physicalKit.buildKit;
    if (buildKit && activeMechanisms.length > 1) add('error', kitOneMechanismFix, { recoveryStage: 'design', recoveryAction: 'Review item' });
    if (buildKit && activeMechanisms.length && !kitCheck) add('error', kitCheckPendingFix, { recoveryStage: 'design', recoveryAction: 'Review item' });
    for (const issue of characterFabricationOutlineIssues(project)) {
        add('error', issue.message, { partId: issue.partId, recoveryStage: 'character', recoveryAction: issue.recoveryAction });
    }
    project.partOrder.forEach(partId => {
        const part = project.parts[partId];
        if (!part?.visible) return;
        const corners = [
            { x: part.transform.x + part.bounds.x * part.transform.scale, y: part.transform.y + part.bounds.y * part.transform.scale },
            { x: part.transform.x + (part.bounds.x + part.bounds.width) * part.transform.scale, y: part.transform.y + part.bounds.y * part.transform.scale },
            { x: part.transform.x + part.bounds.x * part.transform.scale, y: part.transform.y + (part.bounds.y + part.bounds.height) * part.transform.scale },
            { x: part.transform.x + (part.bounds.x + part.bounds.width) * part.transform.scale, y: part.transform.y + (part.bounds.y + part.bounds.height) * part.transform.scale }
        ];
        if (corners.some(p => !insideSheet(p))) add('warning', `${part.id}: visible part extends outside sheet bounds.`, { partId, recoveryStage: 'path', recoveryAction: 'Move part inside sheet' });
    });
    project.sceneObjectOrder.forEach(objectId => {
        const object = project.sceneObjects[objectId];
        if (!object?.visible) return;
        const halfWidth = (object.bounds.width * object.transform.scale) / 2;
        const halfHeight = (object.bounds.height * object.transform.scale) / 2;
        const corners = [
            { x: object.transform.x - halfWidth, y: object.transform.y - halfHeight },
            { x: object.transform.x + halfWidth, y: object.transform.y - halfHeight },
            { x: object.transform.x - halfWidth, y: object.transform.y + halfHeight },
            { x: object.transform.x + halfWidth, y: object.transform.y + halfHeight }
        ];
        if (corners.some(p => !insideSheet(p))) add('warning', `${object.id}: visible object extends outside sheet bounds.`, { recoveryStage: 'character', recoveryAction: 'Move object inside sheet' });
    });
    activeMechanisms.forEach(m => {
        const outputBindings = resolvedMechanismOutputBindings(project, m).filter(binding => binding.enabled !== false);
        validateMechanismPreviewReadiness(m, project.settings.physicalKit).forEach(message => add('error', `${m.id}: ${message}`, { mechanismId: m.id, recoveryStage: 'foundry', recoveryAction: 'Choose ready template' }));
        (bindingWarnings[m.id] ?? []).forEach(message => add('error', `${m.id}: ${message}`, {
            mechanismId: m.id,
            recoveryStage: message.startsWith(OTHER_PART) || isPathFirst(message) ? 'path' : 'design',
            recoveryAction: message.startsWith(OTHER_PART) || isPathFirst(message) ? 'Draw path' : message === FIT_MOTION_FIRST ? 'Fit motion' : message === NOTHING_FITS ? 'Choose mechanism' : message.startsWith(OTHER_HOLE) ? 'Choose hole' : message.startsWith(FIT_AGAIN) ? 'Fit motion' : 'Rebind mechanism target'
        }));
        if (!m.id) add('error', 'Mechanism missing per-instance id.', { recoveryStage: 'design', recoveryAction: 'Select or recreate mechanism' });
        if (!outputBindings.length) add('error', `${m.id}: choose target + path.`, { mechanismId: m.id, recoveryStage: 'design', recoveryAction: 'Choose target + path' });
        const gearFix = gearOutputFix(m, project.settings.physicalKit);
        if (gearFix) add('error', `${m.id}: ${gearFix}`, { mechanismId: m.id, recoveryStage: 'foundry', recoveryAction: gearFix === NOTHING_FITS ? 'Choose mechanism' : 'Change gears' });
        if (buildKit && kitCheck) {
            kitCheck(m, project.settings.physicalKit)
                .blockers.forEach(blocker => add('error', `${m.id}: ${blocker}`, { mechanismId: m.id, recoveryStage: 'design', recoveryAction: blocker === stripsTouchFix ? 'Fit motion' : 'Review item' }));
        }
        outputBindings.forEach(binding => {
            if (binding.targetPartId && !project.parts[binding.targetPartId]) add('error', `${m.id}: missing target part ${binding.targetPartId}.`, { mechanismId: m.id, partId: binding.targetPartId, recoveryStage: 'design', recoveryAction: 'Choose existing part' });
            if (binding.targetSceneObjectId && !project.sceneObjects[binding.targetSceneObjectId]) add('error', `${m.id}: missing target object ${binding.targetSceneObjectId}.`, { mechanismId: m.id, recoveryStage: 'design', recoveryAction: 'Choose existing object' });
            const path = project.paths[binding.pathId];
            if (!path) add('error', `${m.id}: missing path ${binding.pathId}.`, { mechanismId: m.id, pathId: binding.pathId, recoveryStage: 'path', recoveryAction: 'Choose valid path' });
            else {
                const boundMechanism = mechanismWithOutputBindings(m, [binding]);
                const ownerMatches = path.sceneObjectId
                    ? boundMechanism.targetSceneObjectId === path.sceneObjectId
                    : boundMechanism.targetPartId === path.partId;
                if (!ownerMatches) add('error', `${m.id}: path belongs to ${path.sceneObjectId ?? path.partId}.`, { mechanismId: m.id, pathId: binding.pathId, partId: binding.targetPartId, recoveryStage: 'design', recoveryAction: 'Rebind target path' });
            }
        });
        const physicalNumbers = [m.crankLength, m.couplerLength, m.groundLength, m.rockerLength, m.sliderOffset, m.couplerPointDist, m.couplerPointAngle];
        if (m.type === '5bar' || m.type === '6bar' || m.type === 'piston') physicalNumbers.push(m.rodLength ?? Number.NaN);
        if (m.type === 'gear' || m.type === 'gear_linkage' || m.type === 'planetary_gear') physicalNumbers.push(m.gearRatio ?? Number.NaN, m.speed2 ?? Number.NaN);
        if (!physicalNumbers.every(Number.isFinite)) add('error', `${m.id}: bad dimension.`, { mechanismId: m.id, recoveryStage: 'design', recoveryAction: 'Fix dimensions' });
        if ((m.type === 'gear' || m.type === 'gear_linkage' || m.type === 'planetary_gear') && (m.gearRatio ?? 0) === 0) add('error', `${m.id}: gear ratio 0.`, { mechanismId: m.id, recoveryStage: 'foundry', recoveryAction: 'Choose non-zero ratio' });
        if (m.type === 'gear' || m.type === 'gear_linkage' || m.type === 'planetary_gear') {
            const expectedCenterDistance = m.type === 'gear'
                ? gearTrainPitchCenterDistance(m)
                : m.type === 'gear_linkage'
                    ? gearTrainResolvedCenterDistance(m)
                    : m.crankLength + m.rockerLength;
            if (Math.abs(m.groundLength - expectedCenterDistance) > Math.max(1, expectedCenterDistance * 0.03)) {
                add(fabricationSeverity, `${m.id}: snap gear pitch.`, { mechanismId: m.id, recoveryStage: 'foundry', recoveryAction: 'Snap gear pitch' });
            }
        }
        if (m.type === 'rack-pinion' && Math.abs(m.sliderOffset) < Math.max(2, m.crankLength * 0.8)) add('warning', `${m.id}: rack guide too close.`, { mechanismId: m.id, recoveryStage: 'foundry', recoveryAction: 'Move rack guide' });
        if (m.type === 'rack-pinion' && m.rockerLength < m.crankLength * (2 * Math.PI + 2)) add(fabricationSeverity, `${m.id}: rack too short.`, { mechanismId: m.id, recoveryStage: 'foundry', recoveryAction: 'Lengthen rack' });
        const range = sampleFeasibleRange(m, project.settings.physicalKit);
        // The kit check has the line for strips that touch. Gears that have to change first change the motion too.
        const rangeWarning = range.stripsTouch || gearFix ? null : range.warning;
        if (rangeWarning?.startsWith('No motion')) add('error', `${m.id}: ${rangeWarning}.`, { mechanismId: m.id, recoveryStage: 'foundry', recoveryAction: 'Adjust' });
        else if (rangeWarning) add('warning', `${m.id}: ${motionFix(m, project.settings.physicalKit, range)}`, { mechanismId: m.id, recoveryStage: 'foundry', recoveryAction: m.type === '4bar' || m.type === 'gear_linkage' ? 'Change links' : 'Review partial motion' });
        if (m.type === 'cam' && project.settings.physicalKit.boardCells !== 15) {
            add('error', `${m.id}: cam module needs 15x15 board.`, { mechanismId: m.id, recoveryStage: 'blueprint', recoveryAction: 'Use 15x15 kit' });
        }
        mechanismBoardPlacementIssues(project, m).forEach((issue) => {
            add('error', `${m.id}: ${issue.message}`, {
                mechanismId: m.id,
                recoveryStage: 'design',
                recoveryAction: issue.recoveryAction,
            });
        });
    });
    collisionCheck?.(project).forEach(({ severity, message, ...issue }) => add(severity, message, issue));
    jammedPartIssues(project).forEach(({ partId, message }) => add('error', message, { partId, recoveryStage: 'design', recoveryAction: 'Move mechanism' }));
    return { warnings, errors, issues };
};

const checkedProjects = new WeakMap<ProjectState, { kitCheck?: KitMechanismCheck; collisionCheck?: CollisionCheck; result: ReturnType<typeof checkFabricationRules> }>();

/**
 * Every fabrication rule; a kit project's mechanisms also get kitCheck, or one pending blocker while it loads. What runs into each
 * other is there once collisionCheck is.
 * The status dock and Blueprint ask about the same project state on every render, and it never changes.
 */
export const validateForFabricationWith = (project: ProjectState, kitCheck: KitMechanismCheck | undefined, collisionCheck?: CollisionCheck) => {
    const check = project.settings.physicalKit.buildKit ? kitCheck : undefined;
    let checked = checkedProjects.get(project);
    if (!checked || checked.kitCheck !== check || checked.collisionCheck !== collisionCheck) {
        checked = { kitCheck: check, collisionCheck, result: checkFabricationRules(project, check, collisionCheck) };
        checkedProjects.set(project, checked);
    }
    return checked.result;
};
