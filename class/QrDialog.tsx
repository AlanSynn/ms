// Today's link as a code to show on the classroom screen (DESIGN.md "Teacher page").
import { useRef } from 'react';
import { useModalDialog } from '../hooks/useModalDialog';
import { siteName } from './cardsPdf';
import { encodeQr, qrPath, QR_QUIET_ZONE } from './qr';

export const QrDialog = ({ title, link, siteUrl, onClose }: { title: string; link: string; siteUrl: string; onClose: () => void }) => {
  const dialogRef = useRef<HTMLDivElement>(null);
  useModalDialog(true, dialogRef, onClose);
  const code = encodeQr(link);
  const size = code.size + QR_QUIET_ZONE * 2;
  return <div className="dialog-backdrop">
    <div ref={dialogRef} className="dialog qr-dialog" role="dialog" aria-modal="true" aria-labelledby="qr-title" tabIndex={-1} data-testid="teacher-qr">
      <h2 id="qr-title">{title}</h2>
      <svg className="qr-code" viewBox={`${-QR_QUIET_ZONE} ${-QR_QUIET_ZONE} ${size} ${size}`} role="img" aria-label="QR code of the link for the class">
        <path d={qrPath(code)} />
      </svg>
      <p className="dialog-body">Scan this, then type the code on the group's card. Without a camera, open <strong>{siteName(siteUrl)}/app</strong> and choose Group card.</p>
      <div className="dialog-actions">
        <button type="button" className="button" data-autofocus onClick={onClose}>Close</button>
      </div>
    </div>
  </div>;
};
