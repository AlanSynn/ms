// Every saved version of one group project, newest first. View opens one
// read-only in the app, Download keeps it as a file, and Restore makes an earlier
// one the group's newest version: the Worker copies it and deletes nothing.
import { useCallback, useEffect, useState } from 'react';
import { classVersionUrl, type GroupDetail, type ProjectSummary, type VersionSummary } from '../shared/classProtocol';
import { downloadBlob } from './download';
import { deviceLabel, errorText, formatTime, VERSION_KIND_LABELS } from './format';
import { projectFileName, versionFile } from './projectFiles';
import { ActionLine, type PageTools } from './ui';
import { useAction } from './useAction';

export const VersionsList = ({ group, project, tools, reload, readOnly }: {
  group: GroupDetail;
  project: ProjectSummary;
  tools: PageTools;
  reload: () => Promise<void>;
  readOnly: boolean;
}) => {
  const [versions, setVersions] = useState<VersionSummary[] | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const { busy, message, run } = useAction(tools.onError);
  const { api, onError, confirm } = tools;

  const load = useCallback(async () => {
    try {
      setVersions(await api.versions(project.id));
      setFailure(null);
    } catch (error) {
      onError(error);
      setFailure(errorText(error));
    }
  }, [api, onError, project.id]);
  // A new save or a restore advances the project's revision: list again.
  useEffect(() => { void load(); }, [load, project.rev]);

  const download = (version: VersionSummary) => run(`download:${version.id}`, async () => {
    const file = await versionFile(api, project.id, version.id);
    const head = version.id === project.head?.versionId;
    downloadBlob(file, projectFileName(group.name, project.name, head ? undefined : version.createdAt));
  }, `Could not download the version from ${formatTime(version.createdAt)}.`);
  const restore = (version: VersionSummary) => confirm({
    title: `Restore the version from ${formatTime(version.createdAt)}?`,
    body: <p>It becomes the newest version of {project.name} for {group.name}. Nothing is deleted. A device editing it now keeps its work as a separate version.</p>,
    action: 'Restore',
    working: 'Restoring…',
    run: () => run(`restore:${version.id}`, async () => {
      try {
        await api.restore(project.id, version.id, project.rev);
      } finally {
        await reload();
      }
      return 'Restored as the newest version.';
    }),
  });

  if (failure) {
    return <div className="versions">
      <p className="action-line" data-tone="error" role="alert">{failure}</p>
      <button type="button" className="button" onClick={() => void load()}>Try again</button>
    </div>;
  }
  if (!versions) return <p className="versions loading" role="status">Loading versions…</p>;
  return <div className="versions" data-testid="teacher-versions">
    <ul className="rows">
      {versions.map(version => {
        const head = version.id === project.head?.versionId;
        return <li key={version.id} className="row version-row" data-version-kind={version.kind}>
          <div className="row-main">
            <strong>{formatTime(version.createdAt)}{head && <span className="tag">Newest</span>}</strong>
            <span className="row-meta">
              {VERSION_KIND_LABELS[version.kind]} on {deviceLabel(version.deviceKind)}{version.name ? `: ${version.name}` : ''}
            </span>
          </div>
          <div className="row-actions">
            <a className="button" href={classVersionUrl(tools.siteUrl, project.id, version.id)} target="_blank" rel="noopener">View</a>
            <button type="button" className="button" disabled={busy !== null} aria-busy={busy === `download:${version.id}` || undefined}
              onClick={() => void download(version)}>
              {busy === `download:${version.id}` ? 'Preparing…' : 'Download'}
            </button>
            {!head && !readOnly && <button type="button" className="button" disabled={busy !== null}
              aria-busy={busy === `restore:${version.id}` || undefined} onClick={() => restore(version)}>
              {busy === `restore:${version.id}` ? 'Restoring…' : 'Restore'}
            </button>}
          </div>
        </li>;
      })}
    </ul>
    <ActionLine message={message} />
  </div>;
};
