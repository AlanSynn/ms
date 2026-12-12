import { useEffect, useLayoutEffect, useRef, type RefObject } from "react";

const TABBABLE = [
  "a[href]",
  "button:not(:disabled)",
  "input:not(:disabled):not([type=hidden])",
  "select:not(:disabled)",
  "textarea:not(:disabled)",
  "summary",
  '[tabindex]:not([tabindex="-1"])',
].join(",");

/** Visible, enabled controls inside the dialog, in document order. */
const tabbablesIn = (dialog: HTMLElement) =>
  [...dialog.querySelectorAll<HTMLElement>(TABBABLE)].filter(
    (element) => element.getClientRects().length > 0 && !element.closest("[inert]"),
  );

/** Makes every sibling of the dialog and of its ancestors inert; returns the undo. */
const isolateDialog = (dialog: HTMLElement) => {
  const changed: Element[] = [];
  for (let node: Element = dialog; node.parentElement && node !== document.body; node = node.parentElement) {
    for (const sibling of node.parentElement.children) {
      if (sibling === node || sibling.hasAttribute("inert") || sibling.matches("script, style, template")) continue;
      sibling.setAttribute("inert", "");
      changed.push(sibling);
    }
  }
  return () => changed.forEach((element) => element.removeAttribute("inert"));
};

const returnFocus = (opener: HTMLElement | null) => {
  if (!opener?.isConnected || opener === document.body) return;
  opener.focus({ preventScroll: true });
  if (document.activeElement === opener) return;
  // A menu item that opened the dialog is hidden once its menu closes; its menu button is the way back.
  opener.closest("details")?.querySelector<HTMLElement>(":scope > summary")?.focus({ preventScroll: true });
};

/**
 * One modal contract for every dialog: focus moves inside on open ([data-autofocus] first, else the
 * first control), Tab stays inside, the rest of the page is inert, Escape closes from anywhere, and
 * focus returns to the control that opened it.
 */
export const useModalDialog = (
  open: boolean,
  dialogRef: RefObject<HTMLElement | null>,
  onClose: () => void,
) => {
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const openerRef = useRef<HTMLElement | null>(null);

  useLayoutEffect(() => {
    const dialog = dialogRef.current;
    if (!open || !dialog) return;
    const active = document.activeElement;
    // React StrictMode re-runs this effect once focus is already inside; keep the first opener.
    if (!dialog.contains(active)) openerRef.current = active instanceof HTMLElement ? active : null;
    const undoIsolation = isolateDialog(dialog);
    if (!dialog.contains(document.activeElement)) {
      (dialog.querySelector<HTMLElement>("[data-autofocus]:not(:disabled)") ?? tabbablesIn(dialog)[0] ?? dialog)
        .focus({ preventScroll: true });
    }
    return () => {
      undoIsolation();
      const opener = openerRef.current;
      // Wait until shell-level inert state is lifted in the same commit; a dialog that is still
      // connected (StrictMode's dev-only re-run) keeps focus where it is.
      queueMicrotask(() => {
        if (!dialog.isConnected) returnFocus(opener);
      });
    };
  }, [open, dialogRef]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      const dialog = dialogRef.current;
      if (!dialog || event.defaultPrevented) return;
      if (event.key === "Escape") {
        event.preventDefault();
        onCloseRef.current();
        return;
      }
      if (event.key !== "Tab") return;
      const controls = tabbablesIn(dialog);
      const first = controls[0];
      const last = controls.at(-1);
      const active = document.activeElement;
      if (!first || !last) {
        event.preventDefault();
        dialog.focus({ preventScroll: true });
      } else if (!dialog.contains(active)) {
        event.preventDefault();
        (event.shiftKey ? last : first).focus();
      } else if (event.shiftKey && (active === first || active === dialog)) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && active === last) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [open, dialogRef]);
};
