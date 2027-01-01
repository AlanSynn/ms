// The mail that tells the keeper of MotionCraft about a report: one of a work in the gallery (workers/class/gallery.ts), or one
// that somebody sent with Feedback (workers/feedback/). Nobody else gets mail. Cloudflare sends it, and only to an address that
// the account has verified (docs/class-space.md, Operations).
export type MailSender = { send(mail: { from: { email: string; name: string }; to: string; subject: string; text: string }): Promise<unknown> };

export const KEEPER_MAIL_FROM = 'reports@mail.motioncraft.org';

/** A report counts without its mail: it stands on the keeper's page, or on GitHub. So a mail that fails is only noted. */
export const tellKeeper = async (sender: MailSender | undefined, to: string | undefined, subject: string, lines: readonly string[]) => {
  if (!sender || !to) return;
  try {
    await sender.send({ from: { email: KEEPER_MAIL_FROM, name: 'MotionCraft' }, to, subject, text: lines.join('\n') });
  } catch (error) {
    console.error('The mail about a report did not go out.', error);
  }
};
