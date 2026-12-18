import type { SnoozePresetSetting } from "@t3tools/contracts/settings";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";

import { parseIsoMs } from "./localTime.logic";

export const REMINDERS_PATH = "state/mocha-reminders.json";

/** T3's own snooze presets, with the evening later: a reminder for tonight is for after work. */
export const REMINDER_PRESETS: ReadonlyArray<SnoozePresetSetting> = [
  { kind: "after", minutes: 60 },
  { kind: "at", day: "today", time: "20:00" },
  { kind: "at", day: "tomorrow", time: "09:00" },
  { kind: "at", day: "monday", time: "09:00" },
];

const Reminder = Schema.Struct({
  id: Schema.NonEmptyString,
  text: Schema.String,
  dueAt: Schema.String,
  createdAt: Schema.String,
  /** Both set for a reminder about a thread, neither for free text. */
  environmentId: Schema.optionalKey(Schema.String),
  threadId: Schema.optionalKey(Schema.String),
});
export type Reminder = typeof Reminder.Type;

const decodeReminder = Schema.decodeUnknownOption(Reminder);

/**
 * `entries` is the list exactly as stored. Edits replace or remove single entries in it, so a
 * newer version's fields and entries this version cannot read survive every write.
 */
export interface RemindersFile {
  readonly entries: ReadonlyArray<unknown>;
  readonly reminders: ReadonlyArray<Reminder>;
  readonly unreadable: number;
  /** The file's other top-level fields, written back as they were. */
  readonly rest: Readonly<Record<string, unknown>>;
}

const readEntry = (entry: unknown): Reminder | null => {
  const reminder = Option.getOrNull(decodeReminder(entry));
  return reminder !== null && parseIsoMs(reminder.dueAt) !== null ? reminder : null;
};

function fromEntries(entries: ReadonlyArray<unknown>, rest: RemindersFile["rest"]): RemindersFile {
  const byId = new Map<string, Reminder>();
  for (const entry of entries) {
    const reminder = readEntry(entry);
    if (reminder !== null && !byId.has(reminder.id)) byId.set(reminder.id, reminder);
  }
  return {
    entries,
    reminders: [...byId.values()],
    unreadable: entries.length - byId.size,
    rest,
  };
}

export const NO_REMINDERS: RemindersFile = fromEntries([], {});

/** Null when the text is not a version 1 reminders file: the caller must not write over it. */
export function parseRemindersFile(contents: string | null): RemindersFile | null {
  if (contents === null || contents.trim() === "") return NO_REMINDERS;
  let raw: unknown;
  try {
    raw = JSON.parse(contents);
  } catch {
    return null;
  }
  if (typeof raw !== "object" || raw === null) return null;
  const { version, reminders, ...rest } = raw as Record<string, unknown>;
  return version === 1 && Array.isArray(reminders) ? fromEntries(reminders, rest) : null;
}

export function serializeRemindersFile(file: RemindersFile): string {
  return `${JSON.stringify({ ...file.rest, version: 1, reminders: file.entries }, null, 2)}\n`;
}

/** Adds the reminder, or changes the entry that has its id and keeps that entry's other fields. */
export function putReminder(file: RemindersFile, reminder: Reminder): RemindersFile {
  const index = file.entries.findIndex((entry) => readEntry(entry)?.id === reminder.id);
  return fromEntries(
    index < 0
      ? [...file.entries, reminder]
      : file.entries.with(index, { ...(file.entries[index] as object), ...reminder }),
    file.rest,
  );
}

/** Changes nothing when the reminder is gone: another device may have marked it done. */
export function moveReminder(file: RemindersFile, id: string, dueAt: string): RemindersFile {
  const reminder = file.reminders.find((candidate) => candidate.id === id);
  return reminder === undefined ? file : putReminder(file, { ...reminder, dueAt });
}

export function removeReminder(file: RemindersFile, id: string): RemindersFile {
  return fromEntries(
    file.entries.filter((entry) => readEntry(entry)?.id !== id),
    file.rest,
  );
}

export const dueMs = (reminder: Pick<Reminder, "dueAt">): number => Date.parse(reminder.dueAt);

/** Soonest first, so what is due or overdue is at the top. */
export function sortReminders<R extends Pick<Reminder, "id" | "dueAt">>(
  reminders: ReadonlyArray<R>,
): ReadonlyArray<R> {
  return reminders.toSorted((a, b) => dueMs(a) - dueMs(b) || a.id.localeCompare(b.id));
}

/** One line of text: a Scratch note or a title can span several. */
export function reminderText(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

/** For display only. The file is hand-editable, and the stored text is never shortened. */
export function shortReminder(text: string): string {
  return text.length > 300 ? `${text.slice(0, 300)}…` : text;
}
