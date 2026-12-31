import { useEffect, useRef } from "react";
import {
  commandIdForKeyboardEvent,
  type AppCommandHandlerMap,
} from "../utils/appCommands";

type UseAppCommandBindingsOptions = {
  commandHandlers: AppCommandHandlerMap;
  disabled?: boolean;
};

/** Only where somebody types does a shortcut stay with the field: Undo there takes back the typing. */
export const isTypingShortcutTarget = (target: Partial<HTMLInputElement> | null) =>
  Boolean(target?.isContentEditable) ||
  target?.tagName === "TEXTAREA" ||
  (target?.tagName === "INPUT" &&
    !/^(range|checkbox|radio|color|file|button)$/.test(target.type ?? ""));

/**
 * An open dialog owns the keyboard, so Undo or Alt+5 never act on the project behind it. Every
 * dialog in the app is aria-modal, including the stage dialogs the shell does not track (New kit,
 * Recommend, Trace, the imported character review).
 */
const isDialogOpen = () =>
  Array.from(document.querySelectorAll('[aria-modal="true"]')).some(
    (dialog) => dialog.getClientRects().length > 0,
  );

export const useAppCommandBindings = ({
  commandHandlers,
  disabled = false,
}: UseAppCommandBindingsOptions) => {
  const commandHandlersRef = useRef<AppCommandHandlerMap>(commandHandlers);
  commandHandlersRef.current = commandHandlers;

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (disabled) return;
      if (isTypingShortcutTarget(event.target as HTMLInputElement | null)) return;
      if (isDialogOpen()) return;
      const commandId = commandIdForKeyboardEvent(event);
      if (!commandId) return;
      event.preventDefault();
      commandHandlersRef.current[commandId]?.();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [disabled]);
};
