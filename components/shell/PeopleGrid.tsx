import { useMemo } from 'react';
import type { ProjectState } from '../../types';
import * as draw from '../../utils/mechanismPicture';
import { PEOPLE, personProject, type PersonId } from '../../utils/people';
import { ProjectPicture } from './ProjectPicture';

const CHOICES: ReadonlyArray<{ id?: PersonId; says: string }> = [{ says: 'Plain starter rig' }, ...PEOPLE];

/** The plain starter figure and the people. The picture is the label; what it shows is said only to a screen reader. */
export const PeopleGrid = ({ onPick }: { onPick: (project: ProjectState, id?: PersonId) => void }) => {
    const choices = useMemo(() => CHOICES.map(choice => {
        const project = personProject(choice.id);
        return { ...choice, project, picture: { ...project, paths: {}, selectedPartId: undefined, selectedPathId: undefined } };
    }), []);
    return <div className="people-grid" data-testid="people-grid">
        {choices.map(({ id, says, project, picture }) => <button key={says} type="button" className="template-tile primary"
            data-testid={`person-${id ?? 'plain'}`} aria-label={says} onClick={() => onPick(project, id)}>
            <ProjectPicture lessonId={`person-${id ?? 'plain'}`} project={picture} draw={draw} />
        </button>)}
    </div>;
};
