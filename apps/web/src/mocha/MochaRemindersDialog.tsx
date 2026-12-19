import {
  localSnoozeDate,
  localSnoozeTime,
  resolveCustomSnooze,
} from "@t3tools/client-runtime/state/thread-settled";
import { T, useGT, useMessages, Var } from "gt-react";
import { CalendarIcon } from "lucide-react";
import { useId, useState } from "react";

import { Button } from "../components/ui/button";
import { Calendar } from "../components/ui/calendar";
import {
  Dialog,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "../components/ui/dialog";
import { Input } from "../components/ui/input";
import { Label } from "../components/ui/label";
import { Popover, PopoverPopup, PopoverTrigger } from "../components/ui/popover";
import { toastManager } from "../components/ui/toast";
import { useNowMinute } from "../hooks/useNowMinute";
import { useFormattingLocale } from "../i18n/I18nProvider";
import { weekStartsOn } from "../timestampFormat";
import { formatWhen } from "./localTime.logic";
import {
  addReminder,
  closeReminders,
  deleteReminder,
  reminderPresets,
  saveReminder,
  useReminders,
  type PlacedReminder,
  type ReminderDraft,
} from "./mochaReminders";
import { dueMs, REMINDERS_PATH, reminderText, shortReminder } from "./reminders.logic";

const confirmReminder = (title: string, dueAt: string, locale: string | undefined) =>
  toastManager.add({
    type: "success",
    title,
    description: formatWhen(Date.parse(dueAt), Date.now(), locale),
  });

const startOfDay = (at: number) => new Date(new Date(at).setHours(0, 0, 0, 0));

export function MochaRemindersDialog({ draft }: { readonly draft: ReminderDraft }) {
  const gt = useGT();
  const m = useMessages();
  const id = useId();
  const locale = useFormattingLocale();
  const now = Date.parse(`${useNowMinute()}:00Z`);
  const view = useReminders();
  const [initial] = useState(() => new Date(Date.now() + 60 * 60_000));
  const [editing, setEditing] = useState<PlacedReminder | null>(null);
  const [text, setText] = useState(reminderText(draft.text));
  const [date, setDate] = useState(initial);
  const [time, setTime] = useState(localSnoozeTime(initial));
  const [calendarOpen, setCalendarOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const pick = (at: Date) => {
    setDate(at);
    setTime(localSnoozeTime(at));
    setError(null);
  };
  const edit = (reminder: PlacedReminder) => {
    setEditing(reminder);
    setText(reminder.text);
    pick(new Date(dueMs(reminder)));
  };
  const startNew = () => {
    setEditing(null);
    setText("");
    pick(new Date(Date.now() + 60 * 60_000));
  };
  const submit = async () => {
    const dueAt = resolveCustomSnooze(
      { mode: "date", date: localSnoozeDate(date), time },
      new Date(),
    );
    if (reminderText(text) === "") return setError(gt`Write what to remind you of.`);
    if (dueAt === null) return setError(gt`Choose a valid date and time in the future.`);
    setSaving(true);
    const place =
      editing === null ? await addReminder({ text, dueAt, thread: draft.thread }) : editing.place;
    const saved =
      editing === null
        ? place !== null
        : await saveReminder({ ...editing, text: reminderText(text), dueAt });
    setSaving(false);
    if (editing === null && place === "browser" && view.savesTo === "hub") {
      toastManager.add({ type: "warning", title: gt`Saved in this browser only` });
    }
    if (!saved) return setError(gt`Not saved. ${{ file: REMINDERS_PATH }} could not be changed.`);
    if (editing !== null) return startNew();
    confirmReminder(gt`Reminder set`, dueAt, locale);
    closeReminders();
  };
  const remove = async (reminder: PlacedReminder) => {
    if (!(await deleteReminder(reminder))) {
      return setError(gt`Not removed. ${{ file: REMINDERS_PATH }} could not be changed.`);
    }
    if (editing?.id === reminder.id) startNew();
  };

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) closeReminders();
      }}
    >
      <DialogPopup className="sm:max-w-lg">
        <form
          className="flex min-h-0 flex-col"
          onSubmit={(event) => {
            event.preventDefault();
            void submit();
          }}
        >
          <DialogHeader>
            <DialogTitle>
              {editing === null ? <T>New reminder</T> : <T>Edit reminder</T>}
            </DialogTitle>
            <DialogDescription>
              {draft.thread !== null && editing === null ? (
                <T>
                  It opens this thread when due. The thread itself is not snoozed, settled or muted.
                </T>
              ) : (
                <T>It shows under Suggested on Mocha Home when due.</T>
              )}
            </DialogDescription>
          </DialogHeader>
          <DialogPanel>
            <div className="flex flex-col gap-4">
              <Label className="flex flex-col items-stretch" htmlFor={`${id}-text`}>
                <T>Remind me about</T>
                <Input
                  nativeInput
                  autoFocus
                  id={`${id}-text`}
                  data-mocha-sensitive={text === "" ? undefined : ""}
                  value={text}
                  onChange={(event) => {
                    setText(event.target.value);
                    setError(null);
                  }}
                />
              </Label>
              <div className="flex flex-wrap gap-2">
                {reminderPresets(new Date(now), m).map((preset) => {
                  const at = new Date(preset.snoozedUntil);
                  const chosen =
                    localSnoozeDate(at) === localSnoozeDate(date) && localSnoozeTime(at) === time;
                  return (
                    <Button
                      key={preset.id}
                      type="button"
                      size="xs"
                      variant={chosen ? "outline" : "ghost"}
                      aria-pressed={chosen}
                      onClick={() => pick(at)}
                    >
                      {preset.label}
                    </Button>
                  );
                })}
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="flex min-w-0 flex-col gap-2">
                  <Label htmlFor={`${id}-date`}>
                    <T context="calendar date">Date</T>
                  </Label>
                  <Popover open={calendarOpen} onOpenChange={setCalendarOpen}>
                    <PopoverTrigger
                      render={
                        <Button
                          id={`${id}-date`}
                          variant="outline"
                          className="w-full justify-between"
                        />
                      }
                    >
                      {date.toLocaleDateString(locale, {
                        weekday: "short",
                        month: "short",
                        day: "numeric",
                      })}
                      <CalendarIcon className="size-4 text-muted-foreground" />
                    </PopoverTrigger>
                    <PopoverPopup align="start" aria-label={gt`Choose a date`}>
                      <Calendar
                        mode="single"
                        required
                        selected={date}
                        defaultMonth={date}
                        {...(weekStartsOn === undefined ? {} : { weekStartsOn })}
                        disabled={{ before: startOfDay(now) }}
                        onSelect={(selected) => {
                          setDate(selected);
                          setCalendarOpen(false);
                          setError(null);
                        }}
                      />
                    </PopoverPopup>
                  </Popover>
                </div>
                <Label className="flex min-w-0 flex-col items-stretch" htmlFor={`${id}-time`}>
                  <T context="time of day">Time</T>
                  <Input
                    nativeInput
                    id={`${id}-time`}
                    className="h-9 sm:h-8"
                    type="time"
                    required
                    value={time}
                    onChange={(event) => {
                      setTime(event.target.value);
                      setError(null);
                    }}
                  />
                </Label>
              </div>
              {error === null ? null : (
                <p role="alert" className="text-sm text-destructive">
                  {error}
                </p>
              )}
              {view.hubRefused ? (
                <p className="text-sm text-muted-foreground">
                  <T>
                    <Var>{REMINDERS_PATH}</Var> is not a file this version can read, so nothing is
                    written to it.
                  </T>
                </p>
              ) : view.savesTo === "browser" ? (
                <p className="text-sm text-muted-foreground">
                  <T>Saved in this browser only</T>
                </p>
              ) : null}
              {view.unreadable > 0 ? (
                <p className="text-sm text-muted-foreground">
                  {gt`Entries in ${{ file: REMINDERS_PATH }} that could not be read: ${{ count: view.unreadable }}. They stay in the file.`}
                </p>
              ) : null}
              {view.reminders.length > 0 ? (
                <div className="grid gap-2">
                  <h3 id={`${id}-list`} className="text-sm font-medium">
                    <T>Reminders</T>
                  </h3>
                  <ul
                    aria-labelledby={`${id}-list`}
                    className="grid max-h-64 gap-1 overflow-y-auto"
                  >
                    {view.reminders.map((reminder) => (
                      <li
                        key={`${reminder.place}:${reminder.id}`}
                        aria-current={editing?.id === reminder.id ? "true" : undefined}
                        className="flex min-w-0 items-center gap-2 text-sm"
                      >
                        <span className="min-w-0 flex-1">
                          <span data-mocha-sensitive="" className="line-clamp-2 wrap-anywhere">
                            {shortReminder(reminder.text)}
                          </span>
                          <span className="text-xs text-muted-foreground">
                            {dueMs(reminder) <= now
                              ? gt`Due since ${{ time: formatWhen(dueMs(reminder), now, locale) }}`
                              : formatWhen(dueMs(reminder), now, locale)}
                            {reminder.place === "browser" && view.savesTo === "hub"
                              ? ` · ${gt`This browser only`}`
                              : null}
                          </span>
                        </span>
                        <Button
                          type="button"
                          size="xs"
                          variant="ghost"
                          onClick={() => edit(reminder)}
                        >
                          <T>Edit</T>
                        </Button>
                        <Button
                          type="button"
                          size="xs"
                          variant="ghost"
                          onClick={() => void remove(reminder)}
                        >
                          <T>Remove</T>
                        </Button>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
            </div>
          </DialogPanel>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => (editing === null ? closeReminders() : startNew())}
            >
              <T>Cancel</T>
            </Button>
            <Button type="submit" disabled={saving}>
              {editing === null ? <T>Set reminder</T> : <T>Save</T>}
            </Button>
          </DialogFooter>
        </form>
      </DialogPopup>
    </Dialog>
  );
}
