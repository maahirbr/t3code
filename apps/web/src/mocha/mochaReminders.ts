import { executeAtomQuery, runAtomCommand } from "@t3tools/client-runtime/state/runtime";
import {
  resolveSnoozePresets,
  type SnoozePreset,
} from "@t3tools/client-runtime/state/thread-settled";
import { AuthFilesystemWriteScope } from "@t3tools/contracts/auth";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import * as Atom from "effect/reactivity/Atom";
import { useSyncExternalStore } from "react";

import type { MessageResolver } from "../i18n/messages";
import { getFormattingLocale } from "../i18n/runtime";
import { randomUUID } from "../lib/utils";
import { appAtomRegistry } from "../rpc/atomRegistry";
import { readProjects } from "../state/entities";
import { projectEnvironment } from "../state/projects";
import { readEnvironmentScope, useEnvironmentScope } from "../state/session";
import { formatClock } from "./localTime.logic";
import {
  NO_REMINDERS,
  parseRemindersFile,
  moveReminder,
  putReminder,
  REMINDER_PRESETS,
  REMINDERS_PATH,
  reminderText,
  removeReminder,
  serializeRemindersFile,
  sortReminders,
  type Reminder,
  type RemindersFile,
} from "./reminders.logic";
import { findMochaProject } from "./skillCandidates.logic";
import { createStoredValue } from "./storedValue";
import { useHubFile } from "./useHubFile";
import { useMochaProject } from "./useMochaProject";

/** `hub` is the file every device shares. `browser` is this browser's own list. */
export type ReminderPlace = "hub" | "browser";
export interface PlacedReminder extends Reminder {
  readonly place: ReminderPlace;
}

// Null for stored text that is not a reminders file, which is then never written over.
const browserStore = createStoredValue<RemindersFile | null>(
  "mocha:reminders:v1",
  NO_REMINDERS,
  parseRemindersFile,
  (file) => (file === null || file.entries.length === 0 ? null : serializeRemindersFile(file)),
);

function writableHub() {
  const project = findMochaProject(readProjects());
  return project !== null && readEnvironmentScope(project.environmentId, AuthFilesystemWriteScope)
    ? { environmentId: project.environmentId, cwd: project.workspaceRoot }
    : null;
}

type Change = (file: RemindersFile) => RemindersFile;

async function changeHub(change: Change): Promise<boolean> {
  const hub = writableHub();
  if (hub === null) return false;
  const { environmentId, cwd } = hub;
  const atom = projectEnvironment.readFile({
    environmentId,
    input: { cwd, relativePath: REMINDERS_PATH, allowMissing: true },
  });
  // Read fresh: another device or a scheduled job may have written since.
  const current = await executeAtomQuery(appAtomRegistry, atom, {
    label: "Read Mocha reminders",
    refresh: true,
    reportFailure: false,
  });
  if (current._tag === "Failure" || current.value.truncated || current.value.readOnly) return false;
  const file = parseRemindersFile(current.value.exists === false ? null : current.value.contents);
  if (file === null) return false;
  const written = await runAtomCommand(
    appAtomRegistry,
    projectEnvironment.writeFile,
    {
      environmentId,
      input: {
        cwd,
        relativePath: REMINDERS_PATH,
        contents: serializeRemindersFile(change(file)),
      },
    },
    { reportFailure: false },
  );
  if (written._tag === "Failure") return false;
  appAtomRegistry.refresh(atom);
  return true;
}

function changeBrowser(change: Change): boolean {
  const file = browserStore.read();
  if (file === null) return false;
  browserStore.write(change(file));
  return true;
}

// One change at a time: each one writes the whole file it read.
let pending: Promise<unknown> = Promise.resolve();

function apply(place: ReminderPlace, change: Change): Promise<boolean> {
  const next = pending.then(() => (place === "hub" ? changeHub(change) : changeBrowser(change)));
  pending = next.catch(() => undefined);
  return next;
}

export interface NewReminder {
  readonly text: string;
  readonly dueAt: string;
  readonly thread: ScopedThreadRef | null;
}

/** Where the new reminder was saved. The browser keeps it when the hub file cannot. */
export async function addReminder(input: NewReminder): Promise<ReminderPlace | null> {
  const reminder: Reminder = {
    id: randomUUID(),
    text: reminderText(input.text),
    dueAt: input.dueAt,
    createdAt: new Date().toISOString(),
    ...(input.thread === null
      ? {}
      : { environmentId: input.thread.environmentId, threadId: input.thread.threadId }),
  };
  const put: Change = (file) => putReminder(file, reminder);
  if (await apply("hub", put)) return "hub";
  return (await apply("browser", put)) ? "browser" : null;
}

/** Saves the reminder where it lives, also when it was removed meanwhile, so Undo can use it. */
export function saveReminder({ place, ...reminder }: PlacedReminder): Promise<boolean> {
  return apply(place, (file) => putReminder(file, reminder));
}

/** Moves the reminder to a later time, unless it was removed meanwhile. */
export function postponeReminder({ place, id }: PlacedReminder, dueAt: string): Promise<boolean> {
  return apply(place, (file) => moveReminder(file, id, dueAt));
}

export function deleteReminder({ place, id }: PlacedReminder): Promise<boolean> {
  return apply(place, (file) => removeReminder(file, id));
}

export interface RemindersView {
  /** Soonest first. */
  readonly reminders: ReadonlyArray<PlacedReminder>;
  readonly savesTo: ReminderPlace;
  /** Entries in the hub file this version cannot read. They stay in the file. */
  readonly unreadable: number;
  /** The whole hub file is not one this version can read, so nothing is written to it. */
  readonly hubRefused: boolean;
}

export function useReminders(): RemindersView {
  const hub = useMochaProject();
  const canWrite = useEnvironmentScope(hub?.environmentId ?? null, AuthFilesystemWriteScope);
  const read = useHubFile(REMINDERS_PATH);
  const browser = useSyncExternalStore(
    browserStore.subscribe,
    browserStore.read,
    browserStore.read,
  );
  const file =
    read === null || read.exists === false
      ? NO_REMINDERS
      : read.truncated
        ? null
        : parseRemindersFile(read.contents);
  const place = (from: RemindersFile | null, name: ReminderPlace) =>
    (from?.reminders ?? []).map((reminder) => ({ ...reminder, place: name }));
  return {
    reminders: sortReminders([...place(file, "hub"), ...place(browser, "browser")]),
    savesTo: hub !== null && canWrite ? "hub" : "browser",
    unreadable: file?.unreadable ?? 0,
    hubRefused: file === null || read?.readOnly === true,
  };
}

/** T3 resolves the times and labels, so a reminder reads like a snooze in the same menu. */
export function reminderPresets(now: Date, resolve: MessageResolver): ReadonlyArray<SnoozePreset> {
  return resolveSnoozePresets(
    now,
    {
      presets: REMINDER_PRESETS,
      formatTime: (date) => formatClock(date.getTime()),
      locale: getFormattingLocale(),
    },
    resolve,
  ).filter((preset) => preset.id !== "indefinite");
}

export interface ReminderDraft {
  readonly thread: ScopedThreadRef | null;
  readonly text: string;
}

export const remindersDialogAtom = Atom.make<ReminderDraft | null>(null).pipe(
  Atom.keepAlive,
  Atom.withLabel("mocha-reminders:dialog"),
);

/** Opens the reminder form with the list of upcoming reminders under it. */
export function openReminders(draft: ReminderDraft = { thread: null, text: "" }): void {
  appAtomRegistry.set(remindersDialogAtom, draft);
}

export function closeReminders(): void {
  appAtomRegistry.set(remindersDialogAtom, null);
}
