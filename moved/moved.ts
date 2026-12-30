// The page at motionsmith.org/ and motionsmith.org/app/ (docs/deployment.md). MotionCraft is at motioncraft.org now, but a
// browser keeps its projects for each address apart. So this looks for them before it goes on.
import { backupTimeLabel } from '../components/shell/BrowserRecoveryAction';
import { helpOlderBrowser } from '../runtime/olderBrowsers';
import type { UnopenedBackup } from '../runtime/persistence/projectDecisionBoundary';
import { downloadBlob } from '../utils/project';
import { projectSnapshotFileName } from '../utils/projectPersistence';
import { fileOf, findProjects } from './foundProjects';

/** index.html: shows the page instead of going on. */
declare const stay: () => void;
const element = (id: string) => document.getElementById(id)!;
const goOn = element('go-on') as HTMLAnchorElement;

/** Safari's storage has been known to hang without a word. The search goes on all the same, for a computer that is only slow. */
const WAIT_MS = 10_000;

const row = (found: UnopenedBackup) => {
  const { name } = found.project.metadata;
  const line = document.createElement('li');
  const text = document.createElement('div');
  const title = document.createElement('strong');
  const state = document.createElement('small');
  const save = document.createElement('button');
  const say = (news?: string) => { state.textContent = [found.backedUpAt && backupTimeLabel(new Date(found.backedUpAt)), news].filter(Boolean).join(' · '); };
  title.textContent = name;
  state.setAttribute('role', 'status');
  say();
  save.type = 'button';
  save.className = 'button';
  save.textContent = 'Save Project';
  save.setAttribute('aria-label', `Save Project ${name}`);
  save.onclick = async () => {
    save.disabled = true;
    try {
      downloadBlob(projectSnapshotFileName(name, ''), await fileOf(found));
      say('Saved on this computer');
      goOn.textContent = 'Open MotionCraft';
      goOn.className = 'button primary';
    } catch {
      say('This project cannot be saved');
    }
    save.disabled = false;
  };
  text.append(title, state);
  line.append(text, save);
  return line;
};

const start = async () => {
  await helpOlderBrowser();
  const tooLong = setTimeout(stay, WAIT_MS);
  const { projects, unread } = await findProjects();
  clearTimeout(tooLong);
  if (!projects.length && !unread) return location.replace(goOn.href);
  if (projects.length) {
    element('message').textContent = (projects.length > 1
      ? 'This browser still has projects from the old address. Save the ones you need, then choose Open Project at the new one.'
      : 'This browser still has a project from the old address. Save it, then choose Open Project at the new one.')
      + (unread ? ' This page could not read everything that is here.' : '');
    goOn.textContent = 'Go on without saving';
    element('again').hidden = true;
    element('projects').append(...projects.map(row));
  }
  stay();
};
start().catch(stay);
