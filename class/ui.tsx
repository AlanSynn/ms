// Pieces every teacher page section shares.
import type { ConfirmRequest } from './ConfirmDialog';
import type { TeacherApi } from './teacherApi';
import type { ActionMessage, OnError } from './useAction';

/** What the page hands each section: the API, the site address for cards and links, errors, and the confirmation. */
export type PageTools = {
  api: TeacherApi;
  siteUrl: string;
  onError: OnError;
  confirm: (request: ConfirmRequest) => void;
};

/** A section's result line: always in the page, so screen readers announce each new result. */
export const ActionLine = ({ message, testId }: { message: ActionMessage | null; testId?: string }) =>
  <p className="action-line" role="status" aria-live="polite" data-tone={message?.tone} data-testid={testId}>{message?.text}</p>;
