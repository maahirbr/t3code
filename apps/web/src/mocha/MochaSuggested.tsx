import { part, plural, T, useGT, useMessages, Var } from "gt-react";
import { useId, useState, type ReactNode } from "react";

import { useComposerDraftStore } from "../composerDraftStore";
import { Menu, MenuItem, MenuItemDetail, MenuPopup, MenuTrigger } from "../components/ui/menu";
import { toastManager } from "../components/ui/toast";
import { useFormattingLocale } from "../i18n/I18nProvider";
import { cn } from "../lib/utils";
import { formatWhen } from "./localTime.logic";
import { MochaBroadcastText } from "./MochaBroadcastUi";
import { formatWaiting, type MochaHomeThread } from "./mochaHome.logic";
import {
  deleteReminder,
  postponeReminder,
  reminderPresets,
  saveReminder,
  type PlacedReminder,
} from "./mochaReminders";
import {
  MOCHA_ACTION,
  MOCHA_FLUSH_END,
  MOCHA_LINE_ACTION,
  MOCHA_MONO_LABEL,
  MOCHA_SECTION,
  MochaSectionLabel,
} from "./MochaSectionLabel";
import { dueMs, shortReminder } from "./reminders.logic";
import {
  hideSuggestion,
  undoAnswer,
  unsentWorkPrompt,
  voteNotUseful,
  type Suggestion,
  type SuggestionFact,
} from "./suggestions.logic";
import { useSuggestionPrefs } from "./useSuggestions";

const UNDO_MS = 60_000;

/** Text from outside this app's threads: Broadcast blurs it whole. */
function Private({ children }: { readonly children: ReactNode }) {
  return <span data-mocha-sensitive="">{children}</span>;
}

function Title({ thread }: { readonly thread: MochaHomeThread }) {
  return <MochaBroadcastText text={thread.title} />;
}

function Sentence({ fact, now }: { readonly fact: SuggestionFact; readonly now: number }) {
  const gt = useGT();
  const locale = useFormattingLocale();
  const when = (at: number, allDay = false) => formatWhen(at, now, locale, allDay);
  switch (fact.type) {
    case "reminder":
      return (
        <T>
          Reminder:{" "}
          <Var>
            <Private>{shortReminder(fact.reminder.text)}</Private>
          </Var>
          , due <Var>{when(dueMs(fact.reminder))}</Var>.
        </T>
      );
    case "travel": {
      const { unpushed, uncommitted } = fact.work;
      const open = new Intl.ListFormat(locale).format([
        ...(unpushed > 0 ? [gt`${{ count: unpushed }} unpushed`] : []),
        ...(uncommitted > 0 ? [gt`${{ count: uncommitted }} uncommitted`] : []),
      ]);
      return (
        <T>
          <Var>
            <Private>{fact.title}</Private>
          </Var>
          , <Var>{when(fact.at, fact.allDay)}</Var>.{" "}
          <Var>
            <MochaBroadcastText text={fact.work.projectTitle} />
          </Var>{" "}
          still has <Var>{open}</Var>.
        </T>
      );
    }
    case "meeting":
      return (
        <T>
          <Var>
            <Private>{fact.title}</Private>
          </Var>{" "}
          starts at <Var>{when(fact.at)}</Var>.{" "}
          <Var>
            <Title thread={fact.thread} />
          </Var>{" "}
          has run <Var>{formatWaiting(fact.runMinutes)}</Var> and waits on your answer.
        </T>
      );
    case "lane-back":
      return gt`${plural(
        { count: fact.waiting },
        {
          one: part`${{ lane: fact.lane }} came back at ${{ time: when(fact.resetAt) }}. ${{ count: fact.waiting }} thread it stopped still waits.`,
          other: part`${{ lane: fact.lane }} came back at ${{ time: when(fact.resetAt) }}. ${{ count: fact.waiting }} threads it stopped still wait.`,
        },
      )}`;
    case "queue-early":
      return (
        <T>
          <Var>
            <MochaBroadcastText text={fact.title} />
          </Var>{" "}
          is queued for <Var>{when(fact.runsAt)}</Var>, but its model has quota now.
        </T>
      );
    case "lane-low":
      return (
        <Private>
          {fact.exhaustsAt === null
            ? gt`${{ lane: fact.lane }} is ${{ percent: fact.usedPercent }}% used and resets ${{ time: when(fact.resetsAt) }}.`
            : gt`${{ lane: fact.lane }} is ${{ percent: fact.usedPercent }}% used. At this pace it runs out ${{ out: when(fact.exhaustsAt) }}, before its reset ${{ time: when(fact.resetsAt) }}.`}
        </Private>
      );
    case "lane-spare":
      return (
        <Private>
          {gt`${{ lane: fact.lane }} has ${{ percent: fact.leftPercent }}% left and resets ${{ time: when(fact.resetsAt) }}.`}
        </Private>
      );
    case "context":
      return (
        <T>
          <Var>
            <Title thread={fact.thread} />
          </Var>{" "}
          had <Var>{`${fact.usedPercent}%`}</Var> of its context used when you last had it open. It
          may be time to compact.
        </T>
      );
    case "mail":
      return (
        <T>
          <Var>
            <Private>{fact.subject}</Private>
          </Var>{" "}
          from{" "}
          <Var>
            <Private>{fact.from}</Private>
          </Var>{" "}
          may need a reply.
        </T>
      );
    case "quiet":
      return (
        <T>
          Nothing has happened in{" "}
          <Var>
            <Title thread={fact.thread} />
          </Var>{" "}
          for <Var>{`${fact.idleDays}d`}</Var>.
        </T>
      );
    case "brief":
      return (
        <T>
          From the morning brief:{" "}
          <Var>
            <Private>{fact.why === "" ? fact.text : `${fact.text} · ${fact.why}`}</Private>
          </Var>
        </T>
      );
  }
}

export interface SuggestionActions {
  readonly openThread: (thread: MochaHomeThread) => void;
  readonly draftForChat: (text: string) => void;
  readonly focusLaunch: () => void;
}

/** Puts the prompt in the thread's composer, once, and opens the thread. Sends nothing. */
function draftInThread(thread: MochaHomeThread, text: string, open: SuggestionActions) {
  const ref = { environmentId: thread.environmentId, threadId: thread.threadId };
  const store = useComposerDraftStore.getState();
  const current = store.getComposerDraft(ref)?.prompt ?? "";
  if (!current.includes(text)) {
    store.setPrompt(ref, current.trim() === "" ? text : `${current}\n\n${text}`);
  }
  open.openThread(thread);
}

function MainAction(props: {
  readonly fact: SuggestionFact;
  readonly actions: SuggestionActions;
  readonly describedBy: string;
}) {
  const { fact, actions } = props;
  const className = cn(MOCHA_MONO_LABEL, MOCHA_ACTION, MOCHA_FLUSH_END, "text-foreground");
  const url = fact.type === "mail" || fact.type === "brief" ? fact.url : null;
  if (url !== null) {
    return (
      <a
        href={url}
        target="_blank"
        rel="noreferrer"
        aria-describedby={props.describedBy}
        className={className}
      >
        {fact.type === "mail" ? <T>Open mail</T> : <T>Open link</T>}
      </a>
    );
  }
  const thread = "thread" in fact ? fact.thread : null;
  const text =
    fact.type === "reminder" ? fact.reminder.text : fact.type === "brief" ? fact.text : null;
  const [label, run] =
    fact.type === "travel"
      ? [
          <T key="push">Draft the push</T>,
          () => draftInThread(fact.work.thread, unsentWorkPrompt(fact.work), actions),
        ]
      : thread !== null
        ? [<T key="open">Open</T>, () => actions.openThread(thread)]
        : text !== null
          ? [<T key="draft">Draft in Chat</T>, () => actions.draftForChat(text)]
          : [<T key="launch">Quick Launch</T>, actions.focusLaunch];
  return (
    <button type="button" onClick={run} aria-describedby={props.describedBy} className={className}>
      {label}
    </button>
  );
}

function SuggestionRow(props: {
  readonly suggestion: Suggestion;
  readonly now: number;
  readonly actions: SuggestionActions;
  readonly onDone: () => void;
  readonly onLater: (until: number) => void;
  readonly onNotUseful: () => void;
}) {
  const gt = useGT();
  const m = useMessages();
  const { suggestion, now } = props;
  const sentenceId = useId();
  const quiet = cn(MOCHA_MONO_LABEL, MOCHA_LINE_ACTION);
  // "In 1 hour" is for a new reminder: Later means past the current stretch of work.
  const later = reminderPresets(new Date(now), m).filter(({ id }) => !id.startsWith("after:"));
  return (
    <li className="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-(--mocha-space-plate) gap-y-(--mocha-space-mark)">
      <p id={sentenceId} className="line-clamp-3 min-w-0 text-sm wrap-anywhere text-foreground">
        <Sentence fact={suggestion.fact} now={now} />
      </p>
      <MainAction fact={suggestion.fact} actions={props.actions} describedBy={sentenceId} />
      <div
        role="group"
        aria-labelledby={sentenceId}
        className="flex items-center gap-(--mocha-space-body)"
      >
        <button type="button" onClick={props.onDone} className={quiet}>
          <T>Done</T>
        </button>
        <Menu>
          <MenuTrigger
            render={<button type="button" className={quiet} aria-label={gt`Show later`} />}
          >
            <T>Later</T>
          </MenuTrigger>
          <MenuPopup align="start">
            {later.map((preset) => (
              <MenuItem
                key={preset.id}
                onClick={() => props.onLater(Date.parse(preset.snoozedUntil))}
              >
                {preset.label}
                <MenuItemDetail>{preset.whenLabel}</MenuItemDetail>
              </MenuItem>
            ))}
          </MenuPopup>
        </Menu>
        <button type="button" onClick={props.onNotUseful} className={quiet}>
          <T>Not useful</T>
        </button>
      </div>
    </li>
  );
}

/** Under Needs you: at most three things worth a look. Nothing here runs or sends anything. */
export function MochaSuggested(props: {
  readonly suggestions: ReadonlyArray<Suggestion>;
  readonly reminders: ReadonlyArray<PlacedReminder>;
  readonly now: number;
  readonly actions: SuggestionActions;
}) {
  const gt = useGT();
  const locale = useFormattingLocale();
  const { suggestions, now } = props;
  const [prefs, setPrefs] = useSuggestionPrefs();
  const [undo, setUndo] = useState<{
    readonly at: number;
    readonly message: string;
    readonly run: () => void;
  } | null>(null);
  const undoShown = undo !== null && now - undo.at <= UNDO_MS ? undo : null;
  if (suggestions.length === 0 && undoShown === null) return null;

  const change = async (saved: Promise<boolean>) => {
    if (await saved) return true;
    toastManager.add({ type: "error", title: gt`Reminder not changed` });
    return false;
  };
  /** A reminder moves or leaves its own list; any other row is only hidden in this browser. */
  const settle = async (
    suggestion: Suggestion,
    until: number | null,
    message: string,
    notUseful = false,
  ) => {
    const before = prefs;
    const { fact } = suggestion;
    const reminder =
      fact.type === "reminder"
        ? props.reminders.find(({ id }) => id === fact.reminder.id)
        : undefined;
    if (
      reminder !== undefined &&
      !(await change(
        until === null
          ? deleteReminder(reminder)
          : postponeReminder(reminder, new Date(until).toISOString()),
      ))
    ) {
      return;
    }
    // After the reminder's own file: a failed write must leave the row on the page.
    if (notUseful) {
      setPrefs((current) => voteNotUseful(current, suggestion, Date.now()));
    } else if (reminder === undefined) {
      setPrefs((current) => hideSuggestion(current, suggestion.id, Date.now(), until ?? undefined));
    }
    setUndo({
      at: now,
      message,
      run: () => {
        setUndo(null);
        setPrefs((current) => undoAnswer(current, before, suggestion));
        if (reminder !== undefined) void change(saveReminder(reminder));
      },
    });
  };

  return (
    <section aria-labelledby="mocha-suggested" className={MOCHA_SECTION}>
      <MochaSectionLabel id="mocha-suggested">
        <T>Suggested</T>
      </MochaSectionLabel>
      {suggestions.length > 0 ? (
        <ul className="grid grid-cols-1 gap-(--mocha-space-plate)">
          {suggestions.map((suggestion) => (
            <SuggestionRow
              key={suggestion.id}
              suggestion={suggestion}
              now={now}
              actions={props.actions}
              onDone={() => void settle(suggestion, null, gt`Done`)}
              onLater={(until) =>
                void settle(suggestion, until, gt`Back ${{ time: formatWhen(until, now, locale) }}`)
              }
              onNotUseful={() => void settle(suggestion, null, gt`Marked not useful`, true)}
            />
          ))}
        </ul>
      ) : null}
      {undoShown === null ? null : (
        <p role="status" className={cn(MOCHA_MONO_LABEL, "flex gap-(--mocha-space-body)")}>
          {undoShown.message}
          <button
            type="button"
            onClick={undoShown.run}
            className={cn(MOCHA_MONO_LABEL, MOCHA_LINE_ACTION)}
          >
            <T>Undo</T>
          </button>
        </p>
      )}
    </section>
  );
}
