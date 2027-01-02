import type { AppStage, ProjectState } from '../types';
import { STAGES } from '../components/shell/workflowStages';
import { APP_COMMANDS, APP_MENU_GROUPS, commandById, type AppCommandId, type AppMenuId } from './appCommands';
import { contextHelpFor, type ContextHelpId } from './contextHelp';
import { LAYERS, LAYER_FEATURES } from './shownLayers';
import { handoffGate } from './project';

export type LocalFeatureId =
  | 'character.gettingStarted' | 'character.changePerson'
  | 'character.drawPaint' | 'character.drawObject'
  | 'path.draw' | 'path.target' | 'path.addMotion' | 'path.switchMotion' | 'path.trace' | 'path.smoothness'
  | 'foundry.fitPath' | 'foundry.templates' | 'foundry.attach' | 'foundry.use'
  | 'foundry.mechPath' | 'foundry.push' | 'foundry.speed' | 'view.show'
  | 'design.mechanism' | 'blueprint.pdf' | 'blueprint.customParts' | 'assembly.steps'
  | 'playback.play' | 'playback.scrub' | 'options.animationSpeed' | 'project.group' | 'project.together' | 'project.gallery';
export type FeatureId = AppCommandId | LocalFeatureId;
export type SupportFeatureSurface = 'feedback' | 'whatsNew';

export type FeatureDestination = {
  id: FeatureId;
  label: string;
  description: string;
  aliases: readonly string[];
  helpId?: ContextHelpId;
  commandId?: AppCommandId;
  targetId: FeatureId;
  /** Of several steps the open one counts, or else the first. */
  stage?: AppStage | readonly AppStage[];
  menu?: AppMenuId;
  surface?: SupportFeatureSurface;
  unavailable?: string;
};

const commandAliases: Partial<Record<AppCommandId, readonly string[]>> = {
  'project.save': ['save my work', 'keep for tomorrow', 'keep this for next class', 'download project', 'download file', 'snapshot', 'portable copy', 'save a copy'],
  'project.open': ['reopen', 'load my project', 'load file', 'continue my work', 'continue yesterday work', 'open saved file'],
  'project.recoverAutosave': ['lost my work', 'recover autosave', 'restore browser save', 'get work back'],
  'project.new': ['start again', 'blank project', 'new work'],
  'project.versions': ['go back', 'earlier version', 'earlier versions', 'before my changes', 'history'],
  'project.keepVersion': ['keep version', 'keep this version', 'mark version'],
  'project.resetLesson': ['reset starter', 'restore lesson', 'reset lesson'],
  'edit.undo': ['go back', 'fix my last change', 'reverse my last change', 'undo mistake', 'take back change'],
  'edit.redo': ['put change back', 'redo change'],
  'view.fit': ['fit view', 'reset view', 'see everything', 'center canvas', 'whole drawing', 'zoom to fit'],
  'view.zoomIn': ['closer view', 'make view bigger', 'zoom closer'],
  'view.zoomOut': ['farther view', 'make view smaller', 'zoom away'],
  'stage.project': ['project files'],
  'stage.character': ['body parts', 'edit character'],
  'stage.path': ['path editor'],
  'stage.foundry': ['mechanism library'],
  'stage.design': ['mechanism design', 'change mechanism parameters'],
  'stage.blueprint': ['build files'],
  'stage.assembly': ['assembly guide'],
  'options.preferences': ['settings', 'preferences'],
  'help.shortcuts': ['keyboard help', 'keyboard commands'],
  'help.feedback': ['report a bug', 'something is broken', 'something broke', 'suggest a feature', 'suggest an improvement', 'send an idea', 'tell you a problem', 'report a problem'],
  'help.whatsNew': ['updates', 'what is new', 'whats new', 'what changed', 'new things', 'release notes'],
};

const stageControlTargets: Partial<Record<AppStage, LocalFeatureId>> = {
  character: 'character.gettingStarted', path: 'path.draw', foundry: 'foundry.templates',
  design: 'design.mechanism', blueprint: 'blueprint.pdf', assembly: 'assembly.steps',
};

const commandHelpIds: Partial<Record<AppCommandId, ContextHelpId>> = {
  'project.versions': 'project.versions',
};

const commandDestinations: FeatureDestination[] = APP_COMMANDS
  .filter(command => command.menuVisible !== false && command.id !== 'help.findFeature')
  .map(command => {
    const stageTarget = command.stageTarget && stageControlTargets[command.stageTarget];
    const surface = command.id === 'help.feedback' ? 'feedback' : command.id === 'help.whatsNew' ? 'whatsNew' : undefined;
    return {
      id: command.id,
      commandId: command.id,
      label: command.label,
      description: command.description,
      aliases: commandAliases[command.id] ?? [],
      ...(commandHelpIds[command.id] ? { helpId: commandHelpIds[command.id] } : {}),
      targetId: stageTarget ?? command.id,
      ...(stageTarget ? { stage: command.stageTarget } : { menu: command.menu }),
      ...(surface ? { surface } : {}),
    };
  });

const PLAYBACK_STEPS = ['path', 'design', 'assembly', 'foundry'] as const;

type LocalDestination = Omit<FeatureDestination, 'id' | 'targetId' | 'description'> & {
  id: LocalFeatureId;
  description?: string;
};
/** Only builds with the class space have a Group card and the gallery (docs/class-space.md). */
const groupDefinitions: LocalDestination[] = typeof __MOTIONCRAFT_CLASS_SPACE__ !== 'undefined' && __MOTIONCRAFT_CLASS_SPACE__ ? [
  { id: 'project.group', label: 'Group card', description: 'Work on one project with your group, and share it.', stage: 'project', aliases: ['group', 'my group', 'join my class', 'class', 'class code', 'share link', 'team'] },
  { id: 'project.together', label: 'Work together', description: 'Several computers in one project at the same time.', stage: 'project', unavailable: 'Everyone in your group who opens this project works in it together.', aliases: ['invite', 'invite a friend', 'invite others', 'friend', 'share with a friend', 'partner', 'together', 'at the same time', 'two computers', 'join with a code', 'collaborate'] },
  { id: 'project.gallery', label: 'Put in the gallery', description: 'Show your work to everyone, moving.', stage: 'project', unavailable: 'Load a character first.', aliases: ['gallery', 'show it', 'show my work', 'show off', 'share', 'share my project', 'send to a friend', 'publish', 'take it down'] },
] : [];
const localDefinitions: LocalDestination[] = [
  ...groupDefinitions,
  { id: 'character.gettingStarted', label: 'Getting Started', stage: 'character', aliases: ['choose a starter', 'guided project', 'starter rig', 'guide', 'start with example'] },
  { id: 'character.changePerson', label: 'Change person', helpId: 'character.changePerson', stage: 'character', unavailable: 'The motions of this character fit no person.', aliases: ['pick a person', 'another person', 'other person', 'people', 'change character', 'replace character', 'new character', 'different character'] },
  { id: 'character.drawPaint', label: 'Draw & paint', helpId: 'character.drawPaint', stage: 'character', unavailable: 'Choose a part or object to paint.', aliases: ['paint', 'paint a face', 'paint eyes', 'paint clothes', 'paint details', 'brush', 'pencil', 'erase paint', 'erase the middle', 'paint a line', 'filled rectangle', 'filled ellipse', 'base color', 'change shape', 'edit cut outline'] },
  { id: 'character.drawObject', label: 'Draw object', helpId: 'character.drawObject', stage: 'character', aliases: ['draw a prop', 'make a prop', 'add a prop', 'draw a star', 'draw my own object', 'draw a sign', 'single piece figure'] },
  { id: 'path.draw', label: 'Draw path', helpId: 'path.draw', stage: 'path', aliases: ['draw', 'motion', 'pathway', 'move an arm', 'make the hand move', 'sketch movement', 'draw a curve', 'change movement', 'draw a line', 'make character wave'] },
  { id: 'path.target', label: 'Motion target', description: 'Choose the body part or object to move.', stage: 'path', aliases: ['another arm', 'other arm', 'different body part', 'move a leg', 'choose part', 'switch body part'] },
  { id: 'path.addMotion', label: 'Add path', description: 'Choose a target for another path.', stage: 'path', aliases: ['second path', 'another path', 'two paths', 'both arms', 'second motion', 'new motion', 'extra movement', 'more paths'] },
  { id: 'path.switchMotion', label: 'Motions', description: 'Select an existing motion path.', stage: 'path', aliases: ['switch path', 'switch motion', 'existing motions', 'switch the line I made', 'choose existing path', 'edit other path'] },
  { id: 'path.trace', label: 'Trace', helpId: 'path.trace', stage: 'path', aliases: ['trace video', 'copy motion clip', 'track gif', 'video movement'] },
  { id: 'path.smoothness', label: 'Smoothness', helpId: 'path.smoothness', stage: 'path', unavailable: 'Select a motion first.', aliases: ['smooth line', 'less wobbly', 'smooth curve', 'soften path'] },
  { id: 'foundry.fitPath', label: 'Fit motion', helpId: 'foundry.fitPath', stage: 'foundry', aliases: ['fit', 'fit path', 'match my path', 'match this curve', 'fit my motion', 'make mechanism follow line'] },
  { id: 'foundry.templates', label: 'Mechanism templates', description: 'Choose a mechanism to try.', stage: 'foundry', aliases: ['choose a mechanism', 'mechanism choices', 'choose a machine', 'different mechanism', 'gear or linkage', 'machine types'] },
  { id: 'foundry.attach', label: 'Attach to part', stage: 'foundry', aliases: ['connect mechanism', 'attach machine', 'attach to body', 'move attachment'] },
  { id: 'foundry.use', label: 'Use this mechanism', stage: 'foundry', aliases: ['use fitted mechanism', 'keep mechanism', 'assign mechanism', 'finish fit'] },
  { id: 'view.show', label: 'Show', description: 'Choose what the canvas shows: grid, paths, joints and arrows.', stage: ['path', 'character', 'foundry', 'design', 'project', 'assembly'], unavailable: 'Pick a character first.', aliases: ['show or hide', 'hide the grid', 'hide the lines', 'layers', 'what is shown', 'look from the side', 'look from the top', 'side view', 'top view', 'full scene'] },
  { id: LAYER_FEATURES.mechanismPath, label: LAYERS.mechanismPath, description: 'Show the line that the mechanism draws.', stage: ['foundry', 'design'], aliases: ['mechanism line', 'what the mechanism draws', 'mech path', 'trail', 'leave a trail', 'trail of the motion', 'where it has been'] },
  { id: LAYER_FEATURES.push, label: LAYERS.push, description: 'Show an arrow for the push on the moving point.', stage: 'foundry', aliases: ['push', 'force', 'forces', 'force arrow', 'how hard it pushes'] },
  { id: LAYER_FEATURES.speed, label: LAYERS.speed, description: 'Show an arrow that points where the moving point goes.', stage: 'foundry', aliases: ['velocity', 'which way it moves', 'direction arrow'] },
  { id: 'design.mechanism', label: 'Mechanism instance', description: 'Select a mechanism to adjust.', stage: 'design', aliases: ['edit mechanism', 'choose existing mechanism', 'change machine settings'] },
  { id: 'blueprint.pdf', label: 'Download Build PDF', description: 'Print painted pieces, mechanism drawings, and build steps.', stage: 'blueprint', aliases: ['print', 'pdf', 'print my painting', 'print my prop', 'print my character', 'cut out mechanism', 'print mechanism', 'download build files', 'paper mechanism', 'blueprint pdf'] },
  { id: 'blueprint.customParts', label: 'Character outlines PDF', helpId: 'blueprint.customParts', stage: 'blueprint', unavailable: 'Add a character first.', aliases: ['body template', 'cut out', 'paper body pieces', 'cut out my person', 'character pdf', 'print body parts', 'character sheet', 'clean outlines'] },
  { id: 'assembly.steps', label: 'Assembly steps', helpId: 'assembly.steps', stage: 'assembly', unavailable: 'Add a character, cuttable object, or mechanism first.', aliases: ['assemble', 'build steps', 'put it together', 'put the parts together', 'build instructions', 'how to build', 'assemble parts', 'place my prop'] },
  { id: 'playback.play', label: 'Play / Pause', description: 'Watch the current motion.', stage: PLAYBACK_STEPS, aliases: ['play', 'pause', 'watch it move', 'stop animation', 'run motion', 'preview movement'] },
  { id: 'playback.scrub', label: 'Playback scrubber', description: 'Move through the motion or build steps.', stage: PLAYBACK_STEPS, aliases: ['scrub', 'timeline', 'skip ahead', 'animation position'] },
  { id: 'options.animationSpeed', label: 'Animation speed', description: 'Change playback speed.', stage: 'options', aliases: ['speed', 'make it slower', 'slow down', 'make it faster', 'speed up', 'animation speed'] },
];

export const FEATURE_DESTINATIONS: readonly FeatureDestination[] = [
  ...commandDestinations,
  ...localDefinitions.map(definition => ({
    ...definition,
    targetId: definition.id,
    description: definition.description ?? (definition.helpId ? contextHelpFor(definition.helpId).body : ''),
  })),
];

export const featureDestinationById = (id: FeatureId) => FEATURE_DESTINATIONS.find(feature => feature.id === id);

export const resolveFeatureDestination = (feature: FeatureDestination, currentStage: AppStage) => {
  const stage = typeof feature.stage === 'object'
    ? feature.stage.includes(currentStage) ? currentStage : feature.stage[0]
    : feature.stage;
  const stageLabel = STAGES.find(item => item.id === stage)?.label ?? stage;
  const menuLabel = APP_MENU_GROUPS.find(group => group.id === feature.menu)?.label;
  return { ...feature, stage, unavailable: feature.unavailable ?? featureDestinationById(feature.targetId)?.unavailable, location: feature.surface ? 'Help' : stageLabel ?? (menuLabel ? `${menuLabel} menu` : 'Commands') };
};

/** Read-only planning: the ordinary failed-navigation path writes processing state. */
export const planFeatureReveal = (id: FeatureId, project: ProjectState, currentStage: AppStage) => {
  const feature = featureDestinationById(id);
  if (!feature) return { ok: false as const, message: 'Feature unavailable.' };
  const destination = resolveFeatureDestination(feature, currentStage);
  if (destination.stage) {
    const gate = handoffGate(project, destination.stage);
    if (!gate.ok) {
      const message = gate.recoveryStage === 'design' ? 'Fix the mechanism in Design first.'
        : project.partOrder.length ? 'Add character joints first.' : 'Pick a character first.';
      return { ok: false as const, message };
    }
  }
  return { ok: true as const, destination };
};

export const validateFeatureDestinations = () => {
  const errors: string[] = [];
  const ids = new Set<FeatureId>();
  FEATURE_DESTINATIONS.forEach(feature => {
    if (ids.has(feature.id)) errors.push(`Duplicate feature: ${feature.id}`);
    ids.add(feature.id);
    if (feature.commandId && commandById(feature.commandId).menuVisible === false) errors.push(`Hidden command: ${feature.commandId}`);
    if (!feature.label || (!feature.stage && !feature.menu && !feature.surface)) errors.push(`Missing destination: ${feature.id}`);
  });
  FEATURE_DESTINATIONS.forEach(feature => {
    if (!ids.has(feature.targetId)) errors.push(`Unknown target: ${feature.targetId}`);
  });
  return errors;
};
