import { useAtomValue } from "@effect/atom-react";
import { useGT } from "gt-react";
import { lazy, Suspense } from "react";

import { DialogWindow } from "../components/DialogWindow";
import { useNowMinute } from "../hooks/useNowMinute";
import { closeReminders, remindersDialogAtom, useReminders } from "./mochaReminders";
import { dueReminders } from "./suggestions.logic";

const LazyRemindersDialog = lazy(() =>
  import("./MochaRemindersDialog").then((module) => ({ default: module.MochaRemindersDialog })),
);

/** Hosted once at the root, so a thread's menu, the palette and Home can open it. */
export function MochaRemindersHost() {
  const draft = useAtomValue(remindersDialogAtom);
  if (draft === null) return null;
  return (
    <DialogWindow onWindowClosed={closeReminders}>
      <Suspense fallback={null}>
        <LazyRemindersDialog draft={draft} />
      </Suspense>
    </DialogWindow>
  );
}

/** The ambient tier for a due reminder: a quiet mark on the Mocha Home link, never a toast. */
export function MochaReminderDot() {
  const gt = useGT();
  const now = Date.parse(`${useNowMinute()}:00Z`);
  const due = dueReminders(useReminders().reminders, now).length;
  if (due === 0) return null;
  return (
    <span
      role="img"
      aria-label={gt`Reminder due`}
      className="size-1.5 shrink-0 rounded-full bg-(--sidebar-icon-color)"
    />
  );
}
