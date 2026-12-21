// Groups and cards (DESIGN.md "Teacher page"): add groups, print their cards,
// and open a group to see its projects, versions, and card actions. A group name
// is the only thing the teacher writes, and its field says to leave out student names.
import { useState } from 'react';
import { ChevronRight } from 'lucide-react';
import { CLASS_LIMITS, formatGroupCode, type ClassDetailResponse, type GroupDetail, type HeadInfo } from '../shared/classProtocol';
import { groupCardsPdf, type CardGroup } from './cardsPdf';
import { downloadBlob } from './download';
import { deviceLabel, formatTime, plural } from './format';
import { projectFileName, versionFile } from './projectFiles';
import { ActionLine, NameForm, useFocusOnClose, type PageTools } from './ui';
import { useAction } from './useAction';
import { VersionsList } from './VersionsList';
import { safeFileName } from './zip';

type Reload = () => Promise<void>;

const lastSave = (group: GroupDetail) => group.projects.reduce<HeadInfo | null>(
  (latest, project) => (project.head && (!latest || project.head.savedAt > latest.savedAt) ? project.head : latest), null);

const signedIn = (count: number) => (count ? `${plural(count, 'device')} signed in` : 'No devices signed in');

const cardsFile = async (className: string, siteUrl: string, groups: CardGroup[]) => {
  const bytes = await groupCardsPdf({ className, siteUrl, groups, title: `${className} group cards` });
  return new Blob([bytes as Uint8Array<ArrayBuffer>], { type: 'application/pdf' });
};

export const GroupsSection = ({ detail, tools, reload }: { detail: ClassDetailResponse; tools: PageTools; reload: Reload }) => {
  const { api, onError, siteUrl } = tools;
  const { busy, message, run } = useAction(onError);
  const [name, setName] = useState('');
  const archived = detail.class.archivedAt !== null;
  const full = detail.groups.length >= CLASS_LIMITS.groupsPerClass;
  const cards = detail.groups.flatMap(group => (group.code ? [{ name: group.name, code: group.code }] : []));
  const missing = detail.groups.length - cards.length;
  // One primary: Add group until there is a card to print, then Print cards.
  const printIsNext = cards.length > 0;

  const add = () => {
    const groupName = name.trim();
    if (!groupName) return;
    void run('add', async () => {
      const group = await api.addGroup(detail.class.id, groupName);
      setName('');
      await reload();
      return `Added ${group.name}. Code: ${formatGroupCode(group.code)}.`;
    });
  };
  const printAll = () => run('print', async () => {
    downloadBlob(await cardsFile(detail.class.name, siteUrl, cards), `${safeFileName(detail.class.name, 'Class')} cards.pdf`);
    return missing ? `Printed ${plural(cards.length, 'card')}. ${plural(missing, 'group')} need a new card first.` : undefined;
  }, 'Could not make the cards.');

  return <section className="section-block" aria-labelledby="groups-title" data-testid="teacher-groups">
    <div className="section-head">
      <h2 id="groups-title">Groups</h2>
      <div className="section-actions">
        <button type="button" className="button" disabled={busy !== null} onClick={() => void reload()}>Refresh</button>
        {!archived && cards.length > 0 && <button type="button" className="button primary" disabled={busy !== null}
          aria-busy={busy === 'print' || undefined} onClick={() => void printAll()}>
          {busy === 'print' ? 'Making cards…' : 'Print cards'}
        </button>}
      </div>
    </div>
    {detail.groups.length === 0
      ? <p className="empty">No groups yet. Each group gets a card with a QR code and an 8-character code.</p>
      : <ul className="groups">
        {detail.groups.map(group => <GroupRow key={group.id} group={group} detail={detail} tools={tools} reload={reload} archived={archived} />)}
      </ul>}
    {!archived && <NameForm label="Group name" value={name} onChange={setName} onSubmit={add} maxLength={CLASS_LIMITS.groupNameLength}
      placeholder="Table 1" inputDisabled={full} primary={!printIsNext} busy={busy === 'add'}
      canSubmit={busy === null && !full && Boolean(name.trim())} submit={busy === 'add' ? 'Adding…' : 'Add group'}
      hint={full ? `A class can have ${CLASS_LIMITS.groupsPerClass} groups.` : 'Leave out student names.'} />}
    <ActionLine message={message} testId="teacher-groups-status" />
  </section>;
};

const GroupRow = ({ group, detail, tools, reload, archived }: {
  group: GroupDetail; detail: ClassDetailResponse; tools: PageTools; reload: Reload; archived: boolean;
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
    if (!group.code) return;
    downloadBlob(await cardsFile(detail.class.name, siteUrl, [{ name: group.name, code: group.code }]),
      `${safeFileName(group.name, 'Group')} card.pdf`);
  }, 'Could not make the card.');
  const newCard = () => confirm({
    title: `Make a new card for ${group.name}?`,
    body: <p>The old code stops working{group.activeSessions
      ? `, and the ${plural(group.activeSessions, 'device')} signed in with it ${group.activeSessions === 1 ? 'is' : 'are'} signed out`
      : ''}.</p>,
    action: 'Make new card',
    working: 'Making card…',
    run: () => run('card', async () => {
      const issued = await api.newCard(group.id);
      await reload();
      return `New code: ${formatGroupCode(issued.code)}. Print the new card.`;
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
  const download = (projectId: string, projectName: string, versionId: string) => run(`download:${projectId}`, async () => {
    downloadBlob(await versionFile(api, projectId, versionId), projectFileName(group.name, projectName));
  }, `Could not download ${projectName}.`);

  return <li className="group" data-testid="teacher-group" data-group-name={group.name}>
    <details>
      <summary>
        <ChevronRight className="icon group-chevron" aria-hidden="true" />
        <span className="group-name">{group.name}</span>
        {group.code
          ? <span className="group-code" data-testid="teacher-group-code">{formatGroupCode(group.code)}</span>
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
                    {project.head ? `Saved ${formatTime(project.head.savedAt, now)} on ${deviceLabel(project.head.deviceKind)}` : 'Not saved yet'}
                    {open ? `. Open on ${deviceLabel(open.deviceKind)} now.` : ''}
                  </span>
                </div>
                <div className="row-actions">
                  {project.head && <button type="button" className="button" disabled={busy !== null}
                    aria-busy={busy === `download:${project.id}` || undefined}
                    onClick={() => void download(project.id, project.name, project.head!.versionId)}>
                    {busy === `download:${project.id}` ? 'Preparing…' : 'Download'}
                  </button>}
                  {project.head && <button type="button" className="button" aria-expanded={showing}
                    onClick={() => setVersionsOf(showing ? null : project.id)}>Versions</button>}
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
