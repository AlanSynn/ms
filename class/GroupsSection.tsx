// Groups and cards (DESIGN.md "Teacher page"): add groups, print their cards,
// and open a group to see its projects, versions, and card actions. A group name
// is the only thing the teacher writes, and its field says to leave out student names.
// Codes stay hidden until the teacher shows them: this page is often on the classroom screen.
import { useState } from 'react';
import { ChevronRight } from 'lucide-react';
import {
  CLASS_LIMITS, classVersionUrl, formatGroupCode, type ClassDetailResponse, type GroupDetail, type HeadInfo, type ProjectSummary,
} from '../shared/classProtocol';
import { groupCardsFile, printableCards, printsOnCards } from './cardsPdf';
import { downloadBlob } from './download';
import { cardsMade, deviceLabel, formatTime, plural } from './format';
import { projectFileName, versionFile } from './projectFiles';
import { ActionLine, NameForm, useFocusOnClose, type PageTools } from './ui';
import { useAction } from './useAction';
import { VersionsList } from './VersionsList';
import { safeFileName } from './zip';

type Reload = () => Promise<void>;

const lastSave = (group: GroupDetail) => group.projects.reduce<HeadInfo | null>(
  (latest, project) => (project.head && (!latest || project.head.savedAt > latest.savedAt) ? project.head : latest), null);

/** The next name in a row of numbered groups, "Table 8" after "Table 7", so a class of tables is one press each. */
export const nextGroupName = (names: readonly string[]) => {
  let next = names.at(-1) ?? 'Table 0';
  do {
    const last = next;
    next = last.replace(/\d+(?=\D*$)/, digits => String(Number(digits) + 1));
    if (next === last) return '';
  } while (names.includes(next));
  return next;
};

const signedIn = (count: number) => (count ? `${plural(count, 'device')} signed in` : 'No devices signed in');

export const GroupsSection = ({ detail, tools, reload, notLoaded }: {
  detail: ClassDetailResponse; tools: PageTools; reload: Reload;
  /** Why the list could not be loaded again, so what it says may be old. */
  notLoaded?: string;
}) => {
  const { api, onError, siteUrl } = tools;
  const { busy, message, run } = useAction(onError);
  const [name, setName] = useState(() => nextGroupName(detail.groups.map(group => group.name)));
  const [showCodes, setShowCodes] = useState(false);
  const archived = detail.class.archivedAt !== null;
  const full = detail.groups.length >= CLASS_LIMITS.groupsPerClass;
  const { cards, missing } = printableCards(detail.groups);
  const misprinted = [detail.class.name, ...detail.groups.map(group => group.name)].filter(shown => !printsOnCards(shown));
  const taken = detail.groups.some(group => group.name === name.trim());
  // One primary: Add group until there is a card to print, then Print cards.
  const printIsNext = cards.length > 0;

  const add = () => {
    const groupName = name.trim();
    if (!groupName || taken) return;
    void run('add', async () => {
      const group = await api.addGroup(detail.class.id, groupName);
      setName(nextGroupName([...detail.groups.map(other => other.name), group.name]));
      await reload();
      return `Added ${group.name}.`;
    });
  };
  const printAll = () => run('print', async () => {
    const { name: className } = detail.class;
    downloadBlob(await groupCardsFile({ className, siteUrl, groups: cards, title: `${className} group cards` }), `${safeFileName(className, 'Class')} cards.pdf`);
    return cardsMade(cards.length, missing);
  }, 'Could not make the cards.');

  return <section className="section-block" aria-labelledby="groups-title" data-testid="teacher-groups">
    <div className="section-head">
      <h2 id="groups-title">Groups</h2>
      <div className="section-actions">
        {cards.length > 0 && <button type="button" className="button" onClick={() => setShowCodes(!showCodes)}>
          {showCodes ? 'Hide codes' : 'Show codes'}
        </button>}
        <button type="button" className="button" disabled={busy !== null} onClick={() => void reload()}>Refresh</button>
        {!archived && cards.length > 0 && <button type="button" className="button primary" disabled={busy !== null}
          aria-busy={busy === 'print' || undefined} onClick={() => void printAll()}>
          {busy === 'print' ? 'Making cards…' : 'Print cards'}
        </button>}
      </div>
    </div>
    <ActionLine message={notLoaded ? { tone: 'error', text: `This list may be old. ${notLoaded}` } : null} testId="teacher-groups-old" />
    {misprinted.length > 0 && <p className="hint" data-testid="teacher-names-misprinted">
      Cards print ? for some letters of {misprinted.join(', ')}. Rename with the letters A to Z.
    </p>}
    {detail.groups.length === 0
      ? <p className="empty">No groups yet. Each group gets a card with a QR code and an 8-character code.</p>
      : <ul className="groups">
        {detail.groups.map(group => <GroupRow key={group.id} group={group} detail={detail} tools={tools} reload={reload} archived={archived} showCode={showCodes} />)}
      </ul>}
    {!archived && <NameForm label="Group name" value={name} onChange={setName} onSubmit={add} maxLength={CLASS_LIMITS.groupNameLength}
      placeholder="Table 1" selectOnFocus inputDisabled={full} primary={!printIsNext} busy={busy === 'add'}
      canSubmit={busy === null && !full && !taken && Boolean(name.trim())} submit={busy === 'add' ? 'Adding…' : 'Add group'}
      hint={full ? `A class can have ${CLASS_LIMITS.groupsPerClass} groups.` : taken ? `${name.trim()} is there already. Use another name.` : 'Leave out student names.'} />}
    <ActionLine message={message} testId="teacher-groups-status" />
  </section>;
};

const GroupRow = ({ group, detail, tools, reload, archived, showCode }: {
  group: GroupDetail; detail: ClassDetailResponse; tools: PageTools; reload: Reload; archived: boolean; showCode: boolean;
}) => {
  const { api, confirm, onError, siteUrl } = tools;
  const { busy, message, run } = useAction(onError);
  const [renaming, setRenaming] = useState(false);
  const [name, setName] = useState(group.name);
  const [versionsOf, setVersionsOf] = useState<string | null>(null);
  const renameButton = useFocusOnClose<HTMLButtonElement>(renaming);
  const latest = lastSave(group);
  const now = Date.now();

  const rename = () => {
    const groupName = name.trim();
    if (!groupName) return;
    void run('rename', async () => {
      await api.renameGroup(group.id, groupName);
      setRenaming(false);
      await reload();
    });
  };
  const printCard = () => run('print', async () => {
    const { name: className } = detail.class;
    downloadBlob(await groupCardsFile({ className, siteUrl, groups: printableCards([group]).cards, title: `${className} group cards` }),
      `${safeFileName(group.name, 'Group')} card.pdf`);
    return cardsMade(1);
  }, 'Could not make the card.');
  const newCard = () => confirm({
    title: `Make a new card for ${group.name}?`,
    body: <p>The old code stops working{group.activeSessions
      ? `, and the ${plural(group.activeSessions, 'device')} signed in with it ${group.activeSessions === 1 ? 'is' : 'are'} signed out`
      : ''}.</p>,
    action: 'Make new card',
    working: 'Making card…',
    run: () => run('card', async () => {
      await api.newCard(group.id);
      await reload();
      return 'The code changed. Print the new card.';
    }),
  });
  const remove = () => confirm({
    title: `Delete ${group.name}?`,
    body: <p>Its card stops working, and its {plural(group.projects.length, 'project')} and every saved version are deleted. Download projects first to keep a copy.</p>,
    action: 'Delete group',
    working: 'Deleting…',
    danger: true,
    run: () => run('delete', async () => {
      await api.deleteGroup(group.id);
      await reload();
    }),
  });
  const removeProject = (project: ProjectSummary, openOn: string | null) => confirm({
    title: `Delete ${project.name}?`,
    body: <p>Every saved version of it and its share links are deleted for good. Download it first to keep a copy.{
      openOn && ` It is open on ${openOn} now, and that device keeps its own copy.`}</p>,
    action: 'Delete project',
    working: 'Deleting…',
    danger: true,
    run: () => run(`delete:${project.id}`, async () => {
      await api.deleteProject(project.id);
      await reload();
      return `Deleted ${project.name}.`;
    }),
  });
  const download = (projectId: string, projectName: string, versionId: string) => run(`download:${projectId}`, async () => {
    downloadBlob(await versionFile(api, projectId, versionId), projectFileName(group.name, projectName));
  }, `Could not download ${projectName}.`);

  return <li className="group" data-testid="teacher-group" data-group-name={group.name}>
    <details>
      <summary>
        <ChevronRight className="icon group-chevron" aria-hidden="true" />
        <span className="group-name">{group.name}</span>
        {group.code
          ? showCode
            ? <span className="group-code" data-testid="teacher-group-code">{formatGroupCode(group.code)}</span>
            : <span className="row-meta group-code-hidden" data-testid="teacher-group-code">Code hidden</span>
          : <span className="group-code needs-card" data-testid="teacher-group-code">New card needed</span>}
        <span className="row-meta group-devices">{signedIn(group.activeSessions)}</span>
        <span className="row-meta group-saved">{latest ? `Saved ${formatTime(latest.savedAt, now)} on ${deviceLabel(latest.deviceKind)}` : 'Nothing saved yet'}</span>
      </summary>
      <div className="group-body">
        <ul className="rows">
          {group.projects.length === 0 && <li className="row empty">No projects yet. The group's first save to the class makes one.</li>}
          {group.projects.map(project => {
            const open = project.lease && project.lease.until > now ? project.lease : null;
            const showing = versionsOf === project.id;
            return <li key={project.id} className="project" data-testid="teacher-project">
              <div className="row">
                <div className="row-main">
                  <strong>{project.name}</strong>
                  <span className="row-meta">
                    {project.head ? `${project.head.restored ? 'Restored by a teacher' : 'Saved'} ${formatTime(project.head.savedAt, now)}${project.head.restored ? '' : ` on ${deviceLabel(project.head.deviceKind)}`}` : 'Not saved yet'}
                    {open ? `. Open on ${deviceLabel(open.deviceKind)} now.` : ''}
                  </span>
                </div>
                <div className="row-actions">
                  {project.head && <a className="button" href={classVersionUrl(siteUrl, project.id, project.head.versionId)} target="_blank" rel="noopener">View</a>}
                  {project.head && <button type="button" className="button" disabled={busy !== null}
                    aria-busy={busy === `download:${project.id}` || undefined}
                    onClick={() => void download(project.id, project.name, project.head!.versionId)}>
                    {busy === `download:${project.id}` ? 'Preparing…' : 'Download'}
                  </button>}
                  {project.head && <button type="button" className="button" aria-expanded={showing}
                    onClick={() => setVersionsOf(showing ? null : project.id)}>Versions</button>}
                  {!archived && <button type="button" className="button danger-text" disabled={busy !== null}
                    onClick={() => removeProject(project, open && deviceLabel(open.deviceKind))}>Delete</button>}
                </div>
              </div>
              {showing && <VersionsList group={group} project={project} tools={tools} reload={reload} readOnly={archived} />}
            </li>;
          })}
        </ul>
        {/* Results sit between the projects and the card actions, so a download error stays near its project. */}
        <ActionLine message={message} />
        {renaming
          ? <NameForm label="Group name" value={name} onChange={setName} onSubmit={rename} maxLength={CLASS_LIMITS.groupNameLength}
            autoFocus busy={busy === 'rename'} canSubmit={busy === null && Boolean(name.trim())} submit={busy === 'rename' ? 'Saving…' : 'Save'}
            hint="Leave out student names." onCancel={() => { setRenaming(false); setName(group.name); }} />
          : !archived && <div className="row-actions group-actions">
            {group.code && <button type="button" className="button" disabled={busy !== null} aria-busy={busy === 'print' || undefined}
              onClick={() => void printCard()}>{busy === 'print' ? 'Making card…' : 'Print card'}</button>}
            <button type="button" className="button" disabled={busy !== null} onClick={newCard}>New card</button>
            <button ref={renameButton} type="button" className="button" disabled={busy !== null} onClick={() => setRenaming(true)}>Rename</button>
            <button type="button" className="button danger-text" disabled={busy !== null} onClick={remove}>Delete group</button>
          </div>}
      </div>
    </details>
  </li>;
};
