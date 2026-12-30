// Today's link as a code to show on the classroom screen (DESIGN.md "Teacher page"). The text below it says how to go on.
import { useRef, type ReactNode } from 'react';
import { useModalDialog } from '../hooks/useModalDialog';
import { encodeQr, qrPath, qrViewBox } from './qr';

export const QrDialog = ({ title, link, children, onClose }: { title: string; link: string; children: ReactNode; onClose: () => void }) => {
  const dialogRef = useRef<HTMLDivElement>(null);
  useModalDialog(true, dialogRef, onClose);
  const code = encodeQr(link);
  return <div className="dialog-backdrop">
    <div ref={dialogRef} className="dialog qr-dialog" role="dialog" aria-modal="true" aria-labelledby="qr-title" tabIndex={-1} data-testid="teacher-qr">
      <h2 id="qr-title">{title}</h2>
      <svg className="qr-code" viewBox={qrViewBox(code)} role="img" aria-label="QR code of the link for the class">
        <path d={qrPath(code)} />
      </svg>
      {children}
      <div className="dialog-actions">
        <button type="button" className="button" data-autofocus onClick={onClose}>Close</button>
      </div>
    </div>
  </div>;
};
