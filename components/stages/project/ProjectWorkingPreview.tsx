import { useEffect, useMemo } from 'react';
import type { ProjectState } from '../../../types';
import type { PlaybackClock } from '../../../runtime/playback/externalPlaybackClock';
import { viewKeyFor } from '../../../utils/viewer3d';
import { createWorkingPathPreview, workingProjectMechanism } from '../../../utils/workingProjectPreview';
import { DeferredThreePuppetPreview } from '../../DeferredThreePuppetPreview';
import { DesignFoundryPreview } from '../mechanism/DesignFoundryPreview';

export type ProjectWorkingPreviewProps = {
  project: ProjectState;
  angle: number;
  isPlaying: boolean;
  playbackClock: PlaybackClock;
  /** Under this name the view is found again. Design shares the one of the open project. */
  viewKey?: string;
};

const LAYERS_HERE = ['grid'] as const;

const ProjectPathPreview = ({ project, angle, isPlaying, playbackClock, viewKey = viewKeyFor('project', project.metadata.id) }: ProjectWorkingPreviewProps) => {
  const preview = useMemo(() => createWorkingPathPreview(project), [project]);
  const sample = useMemo(() => (phase: number) => preview.sample(phase, playbackClock.getTimelineMs() || undefined), [playbackClock, preview]);
  const pose = useMemo(() => sample(angle), [angle, sample]);
  useEffect(() => playbackClock.setTimelineDuration(preview.durationMs), [playbackClock, preview.durationMs]);
  const hasContent = project.partOrder.some(id => project.parts[id]?.visible) ||
    project.sceneObjectOrder.some(id => project.sceneObjects[id]?.visible) || preview.paths.length > 0;
  if (!hasContent) return <div className="blueprint-empty-state" data-testid="project-working-empty">No visible parts</div>;
  return <section className="canvas-workspace" data-testid="project-working-preview"
    data-renderer-source="ThreePuppetPreview" data-working-phase={angle} data-working-motion-source={pose ? 'authored-paths' : 'character'}>
    <DeferredThreePuppetPreview
      project={project}
      skeleton={pose?.skeleton ?? project.skeleton}
      animatedParts={pose?.parts}
      animatedSceneObjects={pose?.sceneObjects}
      paths={preview.paths}
      selectedPathId={project.selectedPathId}
      playback={{ clock: playbackClock, sample: phase => isPlaying ? sample(phase) : undefined }}
      motionAt={preview.sample}
      viewKey={viewKey}
      layers={LAYERS_HERE}
      showPathHandles={false}
      fullScene
      testId="project-three-puppet"
    />
  </section>;
};

// The stage lazy-loads this boundary. Exactly one existing renderer owns the view.
export const ProjectWorkingPreview = (props: ProjectWorkingPreviewProps) => {
  const mechanism = workingProjectMechanism(props.project);
  return mechanism
    ? <DesignFoundryPreview {...props} mechanism={mechanism} presentation="project" />
    : <ProjectPathPreview {...props} />;
};
