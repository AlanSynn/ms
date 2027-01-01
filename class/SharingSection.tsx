// Share links (docs/class-space.md): groups make read-only links in the app, for
// 14 days. Here the teacher allows links outside the class and revokes any link.
// Turning outside links off closes the existing ones for good.
import type { ClassDetailResponse, ShareSummary } from '../shared/classProtocol';
import { formatDate, formatTime, plural } from './format';
import { ActionLine, type PageTools } from './ui';
import { useAction } from './useAction';

const linkState = (share: ShareSummary, now: number) =>
  share.revokedAt !== null ? 'Revoked' : share.expiresAt <= now ? 'Expired' : `Expires ${formatDate(share.expiresAt)}`;

export const SharingSection = ({ detail, tools, reload }: { detail: ClassDetailResponse; tools: PageTools; reload: () => Promise<void> }) => {
  const { api, confirm, onError } = tools;
  const { busy, message, run } = useAction(onError);
  const now = Date.now();
  const archived = detail.class.archivedAt !== null;
  const live = (share: ShareSummary) => share.revokedAt === null && share.expiresAt > now;
  const shares = [...detail.shares].sort((a, b) => Number(live(b)) - Number(live(a)) || b.createdAt - a.createdAt);

  const setOutside = (allow: boolean) => run('outside', async () => {
    await api.patchClass(detail.class.id, { shareOutside: allow });
    await reload();
    return allow ? 'New links can open outside the class.' : 'Links open only in the class.';
  });
  const toggle = async (allow: boolean) => {
    // A group can have made a link since this page was read.
    const made = allow ? [] : (await api.classDetail(detail.class.id).catch(() => detail)).shares;
    const outsideLinks = made.filter(share => live(share) && share.scope === 'link').length;
    if (!outsideLinks) { void setOutside(allow); return; }
    confirm({
      title: 'Close links outside the class?',
      body: <p>{plural(outsideLinks, 'link')} will open only on devices signed in to this class, even if you allow outside links again later.</p>,
      action: 'Close outside links',
      working: 'Closing links…',
      run: () => setOutside(false),
    });
  };
  const revoke = (share: ShareSummary) => confirm({
    title: `Revoke the link to ${share.projectName}?`,
    body: <p>The link from {share.groupName} stops working now. The project does not change.</p>,
    action: 'Revoke link',
    working: 'Revoking…',
    danger: true,
    run: () => run(`revoke:${share.id}`, async () => {
      await api.revokeShare(share.id);
      await reload();
      return 'Link revoked.';
    }),
  });

  return <section className="section-block" aria-labelledby="sharing-title" data-testid="teacher-sharing">
    <h2 id="sharing-title">Share links</h2>
    <label className="toggle-row">
      <span>
        <strong>Allow links outside the class</strong>
        <span className="hint">{detail.class.shareOutside ? 'New links open for anybody who has them. Earlier links stay in the class.' : 'Links open only on devices signed in to this class.'} Links end after 14 days.</span>
      </span>
      <input type="checkbox" checked={detail.class.shareOutside} disabled={busy !== null || archived}
        onChange={event => void toggle(event.target.checked)} />
    </label>
    {shares.length === 0
      ? <p className="empty">No links yet. A group makes one from its project in the app.</p>
      : <ul className="rows">
        {shares.map(share => <li key={share.id} className="row" data-testid="teacher-share" data-share-live={live(share) ? 'true' : 'false'}>
          <div className="row-main">
            <strong>{share.projectName}</strong>
            <span className="row-meta">
              {share.groupName}, made {formatTime(share.createdAt, now)}. {share.scope === 'link' ? 'Anyone with the link' : 'Class only'}. {linkState(share, now)}.
            </span>
          </div>
          {live(share) && <div className="row-actions">
            <button type="button" className="button danger-text" disabled={busy !== null} onClick={() => revoke(share)}>Revoke</button>
          </div>}
        </li>)}
      </ul>}
    <ActionLine message={message} />
  </section>;
};
