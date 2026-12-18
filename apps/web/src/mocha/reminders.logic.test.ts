import { resolveSnoozePresets } from "@t3tools/client-runtime/state/thread-settled";
import { describe, expect, it } from "vite-plus/test";

import {
  moveReminder,
  NO_REMINDERS,
  parseRemindersFile,
  putReminder,
  REMINDER_PRESETS,
  removeReminder,
  serializeRemindersFile,
  type Reminder,
} from "./reminders.logic";

const reminder = (id: string, overrides: Partial<Reminder> = {}): Reminder => ({
  id,
  text: `text ${id}`,
  dueAt: "2026-12-20T02:00:00.000Z",
  createdAt: "2026-12-18T02:00:00.000Z",
  ...overrides,
});

describe("reminders file", () => {
  it("keeps entries and fields it cannot read through an edit and a removal", () => {
    const stored = JSON.stringify({
      version: 1,
      note: "mine",
      reminders: [
        { ...reminder("a"), repeats: "weekly" },
        { id: "b", dueAt: "whenever" },
        "not an entry",
        reminder("c"),
      ],
    });
    const file = parseRemindersFile(stored)!;
    expect(file.reminders.map(({ id }) => id)).toEqual(["a", "c"]);
    expect(file.unreadable).toBe(2);

    const edited = removeReminder(putReminder(file, reminder("a", { text: "changed" })), "c");
    expect(moveReminder(edited, "c", "2026-12-21T02:00:00.000Z")).toBe(edited);
    const written = JSON.parse(serializeRemindersFile(edited));
    expect(written.note).toBe("mine");
    expect(written.reminders).toEqual([
      { ...reminder("a", { text: "changed" }), repeats: "weekly" },
      { id: "b", dueAt: "whenever" },
      "not an entry",
    ]);
  });

  it("starts empty from a missing file and refuses what it could damage", () => {
    expect(parseRemindersFile(null)).toBe(NO_REMINDERS);
    expect(parseRemindersFile(" \n")).toBe(NO_REMINDERS);
    for (const contents of ["{", "[]", "null", '{"version":2,"reminders":[]}', '{"version":1}']) {
      expect(parseRemindersFile(contents)).toBeNull();
    }
  });
});

describe("reminder presets", () => {
  const times = (now: Date) =>
    resolveSnoozePresets(now, { presets: REMINDER_PRESETS })
      .filter(({ id }) => id !== "indefinite")
      .map(({ snoozedUntil }) => {
        const at = new Date(snoozedUntil);
        return [at.getDate(), at.getHours(), at.getMinutes()];
      });

  it("offers an hour, tonight, tomorrow morning and next Monday", () => {
    // Friday.
    expect(times(new Date(2026, 11, 18, 14, 5))).toEqual([
      [18, 15, 5],
      [18, 20, 0],
      [19, 9, 0],
      [21, 9, 0],
    ]);
  });

  it("drops tonight once it has passed, and the second Monday on a Sunday", () => {
    expect(times(new Date(2026, 11, 20, 21, 0))).toEqual([
      [20, 22, 0],
      [21, 9, 0],
    ]);
  });
});
