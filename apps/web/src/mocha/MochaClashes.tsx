import { useAtomValue } from "@effect/atom-react";
import { AuthFilesystemReadScope, AuthOrchestrationOperateScope } from "@t3tools/contracts/auth";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import * as Atom from "effect/reactivity/Atom";
import { part, plural, T, useGT } from "gt-react";
import { Fragment, useEffect, useEffectEvent, useRef, useState } from "react";

import { Button } from "../components/ui/button";
import { Textarea } from "../components/ui/textarea";
import { toastManager } from "../components/ui/toast";
import { useLocalStorage } from "../hooks/useLocalStorage";
import { cn, newMessageId } from "../lib/utils";
import { useRightPanelStore } from "../rightPanelStore";
import { appAtomRegistry } from "../rpc/atomRegistry";
import { reviewEnvironment } from "../state/review";
import { readEnvironmentScopeDenied, useEnvironmentScope } from "../state/session";
import { threadEnvironment } from "../state/threads";
import { useAtomQueryRunner } from "../state/use-atom-query-runner";
import { useOrchestrationCommand } from "../state/use-orchestration-command";
import { isThreadPoppedOut, revealThreadPopout } from "../threadPopoutStore";
import {
  type Clash,
  clashWarningPrompt,
  type ClashFolder,
  deriveClashFolders,
  dismissClash,
  DISMISSED_CLASHES_STORAGE_KEY,
  type DismissedClashes,
  DismissedClashesSchema,
  type FolderChanges,
  formatLineRange,
  isClashDismissed,
  isSingleLine,
  readFolderChanges,
  restoreClash,
  scanClashes,
  type SharedFile,
} from "./clashes.logic";
import { useMochaBroadcast } from "./mochaBroadcast";
import { MochaBroadcastText } from "./MochaBroadcastUi";
import { ErrorLine } from "./MochaCardParts";
import type { MochaHomeThread } from "./mochaHome.logic";
import {
  MOCHA_LABEL,
  MOCHA_LINK,
  MOCHA_SECTION,
  MOCHA_SECTION_HEADER,
  MOCHA_TITLE,
  MochaSectionLabel,
} from "./MochaSectionLabel";
import { failureMessage } from "./needsYouShared";
import { redactSensitiveTextCached } from "./redact.logic";
import { useOpenMochaThread } from "./useMochaHomeThreads";

const SCAN_SETTLE_MS = 1_500;
const SCAN_EVERY_MS = 30_000;
const READ_TIMEOUT_MS = 30_000;
const FOLDER_READ_KEPT_MS = 5 * 60_000;
const FILES_SHOWN = 3;
const RANGES_SHOWN = 3;
const NO_DISMISSED: DismissedClashes = {};

/** Outlives Home, so coming back shows the last result at once and does not scan again. */
const lastScanAtom = Atom.make<{
  readonly startedAt: number;
  readonly clashes: ReadonlyArray<Clash>;
}>({ startedAt: 0, clashes: [] }).pipe(Atom.keepAlive, Atom.withLabel("mocha-clashes:last-scan"));

/** The last file list of each folder, so a run that ends in one folder does not re-read the rest. */
const folderReads = new Map<
  string,
  { readonly stamp: string; readonly readAt: number; readonly changes: FolderChanges }
>();

const refOf = (thread: MochaHomeThread): ScopedThreadRef => ({
  environmentId: thread.environmentId,
  threadId: thread.threadId,
});

/**
 * Scans a moment after Home opens and after a run starts or ends, at most twice a minute. While
 * two threads work in one folder it goes on scanning, since its files change during the runs.
 */
function useClashScan(projects: ReadonlyArray<ReadonlyArray<ClashFolder>>) {
  const { clashes } = useAtomValue(lastScanAtom);
  const [scanning, setScanning] = useState(false);
  /** What the last scan since Home opened covered. */
  const [scannedKey, setScannedKey] = useState<string | null>(null);
  const scanRef = useRef<AbortController | null>(null);
  const readPreview = useAtomQueryRunner(reviewEnvironment.diffPreview, {
    reportFailure: false,
    refresh: true,
  });
  const readPatch = useAtomQueryRunner(reviewEnvironment.diffFilePatch, { reportFailure: false });

  const scanKey = projects
    .flat()
    .map((folder) => `${folder.key}\n${folder.stamp}`)
    .join("\n\n");
  const isFolderShared = projects.flat().some((folder) => folder.activeKeys.length > 1);

  const scan = async (everything: boolean) => {
    scanRef.current?.abort();
    const controller = new AbortController();
    scanRef.current = controller;
    const { signal } = controller;
    const startedAt = Date.now();
    setScanning(true);
    const canRead = (folder: ClashFolder) =>
      !signal.aborted && !readEnvironmentScopeDenied(folder.environmentId, AuthFilesystemReadScope);
    const call = () => ({
      signal: AbortSignal.any([signal, AbortSignal.timeout(READ_TIMEOUT_MS)]),
    });
    const found = await scanClashes(projects, {
      folder: async (folder) => {
        if (!canRead(folder)) return null;
        const last = folderReads.get(folder.key);
        const isCurrent =
          last?.stamp === folder.stamp &&
          folder.activeKeys.length === 0 &&
          startedAt - last.readAt < FOLDER_READ_KEPT_MS;
        if (last !== undefined && isCurrent && !everything) return last.changes;
        const result = await readPreview(
          { environmentId: folder.environmentId, input: { cwd: folder.cwd, metadataOnly: true } },
          call(),
        );
        // A failed read says nothing about the folder, so its last list still counts.
        if (result._tag !== "Success") return last?.changes ?? null;
        const changes = readFolderChanges(result.value);
        if (changes === null) folderReads.delete(folder.key);
        else folderReads.set(folder.key, { stamp: folder.stamp, readAt: startedAt, changes });
        return changes;
      },
      patch: async (folder, file, mergeBase) => {
        if (!canRead(folder)) return null;
        const result = await readPatch(
          {
            environmentId: folder.environmentId,
            input: {
              // The fingerprint names the content, so an unchanged file is not read again.
              cacheKey: `mocha-clashes:${file.fingerprint ?? startedAt}`,
              request: {
                cwd: folder.cwd,
                mergeBase,
                file: {
                  path: file.path,
                  previousPath: file.previousPath,
                  // Lets the server skip its search for untracked files.
                  ...(file.changeType === undefined ? {} : { changeType: file.changeType }),
                  sourceKind: "branch-range",
                },
              },
            },
          },
          call(),
        );
        return result._tag === "Success" ? result.value : null;
      },
    }).finally(() => {
      // A newer scan took over and is still at work.
      if (scanRef.current !== controller) return;
      setScannedKey(scanKey);
      setScanning(false);
    });
    if (signal.aborted) return;
    const listed = new Set(projects.flat().map((folder) => folder.key));
    for (const key of folderReads.keys()) if (!listed.has(key)) folderReads.delete(key);
    appAtomRegistry.set(lastScanAtom, { startedAt, clashes: found });
  };

  const onScanDue = useEffectEvent(() => void scan(false));
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Reads the servers' worktrees on a timer; the wait lets a burst of changes settle into one scan.
  useEffect(() => {
    if (scanKey === "" || scanning) return;
    if (scannedKey === scanKey && !isFolderShared) return;
    const nextAt = appAtomRegistry.get(lastScanAtom).startedAt + SCAN_EVERY_MS;
    const timer = setTimeout(onScanDue, Math.max(SCAN_SETTLE_MS, nextAt - Date.now()));
    return () => clearTimeout(timer);
  }, [scanKey, scannedKey, scanning, isFolderShared]);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Leaving Home stops the reads still in flight.
  useEffect(() => () => scanRef.current?.abort(), []);

  return { clashes, scanning, refresh: () => void scan(true) };
}

function useOpenSideBySide() {
  const openThread = useOpenMochaThread();
  return (threads: ReadonlyArray<MochaHomeThread>) => {
    const [first, second] = threads;
    if (first === undefined || second === undefined) return;
    // A thread with its own window shows no other thread in its panel, so the other one hosts.
    const isFirstOut = isThreadPoppedOut(refOf(first));
    const main = isFirstOut ? second : first;
    const beside = isFirstOut ? first : second;
    if (!revealThreadPopout(refOf(beside))) {
      useRightPanelStore.getState().openThread(refOf(main), beside.threadId);
    }
    openThread(refOf(main));
  };
}

function SharedFileRow({ file }: { readonly file: SharedFile }) {
  const gt = useGT();
  const broadcast = useMochaBroadcast();
  const { path, detail } = file;
  const ranges = detail.type === "lines" ? detail.ranges : [];
  const lines = ranges.slice(0, RANGES_SHOWN).map(formatLineRange).join(", ");
  const more = ranges.length - RANGES_SHOWN;
  return (
    <li className="contents">
      <span className="min-w-0 truncate text-left font-mono text-foreground" dir="rtl">
        <bdi>{broadcast ? redactSensitiveTextCached(path) : path}</bdi>
      </span>
      <span className="whitespace-nowrap text-muted-foreground tabular-nums">
        {detail.type === "lines"
          ? more > 0
            ? gt`lines ${{ lines }} + ${{ count: more }} more`
            : isSingleLine(ranges)
              ? gt`line ${{ lines }}`
              : gt`lines ${{ lines }}`
          : detail.type === "both-new"
            ? gt`both add this file`
            : detail.type === "other-lines"
              ? gt`different lines`
              : gt`lines not compared`}
      </span>
    </li>
  );
}

/** The warning, ready to edit. Nothing is sent before the person presses Send. */
function WarnForm(props: {
  readonly clash: Clash;
  readonly threads: ReadonlyArray<MochaHomeThread>;
  readonly onClose: () => void;
}) {
  const gt = useGT();
  const { threads } = props;
  const startTurn = useOrchestrationCommand(threadEnvironment.startTurn, { reportFailure: false });
  const [text, setText] = useState(() => clashWarningPrompt(props.clash, threads));
  const [sentKeys, setSentKeys] = useState<ReadonlyArray<string>>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const send = async () => {
    if (busy || text.trim() === "") return;
    setBusy(true);
    setError(null);
    const results = await Promise.all(
      threads
        // After a failure, Send goes only to the threads that did not get it.
        .filter((thread) => !sentKeys.includes(thread.key))
        .map(async (thread) => ({
          thread,
          result: await startTurn({
            environmentId: thread.environmentId,
            input: {
              threadId: thread.threadId,
              message: {
                messageId: newMessageId(),
                role: "user",
                text: text.trim(),
                attachments: [],
              },
              runtimeMode: thread.runtimeMode,
              interactionMode: thread.interactionMode,
              dispatchMode: "steer",
              createdAt: new Date().toISOString(),
            },
          }),
        })),
    );
    const failed = results.filter(({ result }) => result._tag !== "Success");
    setBusy(false);
    if (failed.length === 0) {
      toastManager.add({ type: "success", title: gt`Warning sent` });
      props.onClose();
      return;
    }
    setSentKeys([
      ...sentKeys,
      ...results.filter(({ result }) => result._tag === "Success").map(({ thread }) => thread.key),
    ]);
    const { thread, result } = failed[0]!;
    const reason = failureMessage(result, gt`Message not sent.`) ?? gt`Message not sent.`;
    setError(gt`${{ title: thread.title }}: ${{ reason }}`);
  };

  return (
    <div className="grid min-w-0 gap-(--mocha-space-row)">
      <div data-mocha-sensitive="">
        <Textarea
          size="sm"
          value={text}
          disabled={busy}
          onChange={(event) => setText(event.target.value)}
          aria-label={gt`Message to the threads`}
        />
      </div>
      <div className="flex flex-wrap items-center justify-between gap-(--mocha-space-row)">
        <p className={MOCHA_LABEL}>
          <T>Each thread gets this message. An idle thread starts a turn.</T>
        </p>
        <div className="ml-auto flex items-center gap-(--mocha-space-row) pointer-coarse:*:h-9">
          <Button size="xs" variant="ghost" disabled={busy} onClick={props.onClose}>
            <T>Cancel</T>
          </Button>
          <Button size="xs" disabled={busy || text.trim() === ""} onClick={() => void send()}>
            <T context="verb, sends a message">Send</T>
          </Button>
        </div>
      </div>
      <ErrorLine error={error} />
    </div>
  );
}

function ClashRow(props: {
  readonly clash: Clash;
  readonly threads: ReadonlyArray<MochaHomeThread>;
  readonly dismissed: boolean;
  readonly onDismissedChange: (dismissed: boolean) => void;
}) {
  const gt = useGT();
  const { clash, threads } = props;
  const openThread = useOpenMochaThread();
  const openSideBySide = useOpenSideBySide();
  const canOperate = useEnvironmentScope(clash.environmentId, AuthOrchestrationOperateScope);
  const [warning, setWarning] = useState(false);
  const files = clash.files.slice(0, FILES_SHOWN);
  const moreFiles = clash.files.length - files.length;
  const projectName = threads[0]?.projectName;
  const kind =
    clash.kind === "lines"
      ? gt`Line clash`
      : clash.kind === "file"
        ? gt`Same file`
        : gt`Shared folder`;
  return (
    <li className="grid min-w-0 grid-cols-1 gap-(--mocha-space-row) px-(--mocha-space-plate) py-(--mocha-space-body)">
      <div className="min-w-0">
        <div className="flex min-w-0 flex-wrap items-center gap-x-(--mocha-space-row)">
          {threads.map((thread, index) => (
            <Fragment key={thread.key}>
              {index > 0 ? (
                <span aria-hidden className="text-sm text-muted-foreground">
                  ↔
                </span>
              ) : null}
              <button
                type="button"
                onClick={() => openThread(refOf(thread))}
                className={cn(MOCHA_TITLE, "max-w-full")}
              >
                <MochaBroadcastText text={thread.title} />
              </button>
            </Fragment>
          ))}
        </div>
        <p
          data-mocha-meta=""
          className={cn(MOCHA_LABEL, "flex min-w-0 gap-(--mocha-space-body) whitespace-nowrap")}
        >
          <span
            className={cn("shrink-0", clash.kind === "file" ? null : "text-warning-foreground")}
          >
            {kind}
          </span>
          {projectName ? <span className="truncate">{projectName}</span> : null}
        </p>
      </div>
      {clash.kind === "folder" ? (
        <p className="text-xs text-muted-foreground">
          {gt`${plural(
            { count: clash.fileCount },
            {
              one: part`${{ count: clash.fileCount }} uncommitted file. These threads can overwrite each other.`,
              other: part`${{ count: clash.fileCount }} uncommitted files. These threads can overwrite each other.`,
            },
          )}`}
        </p>
      ) : (
        <ul className="grid min-w-0 grid-cols-[fit-content(100%)_auto] gap-x-(--mocha-space-plate) gap-y-(--mocha-space-mark) justify-start text-xs">
          {files.map((file) => (
            <SharedFileRow key={file.path} file={file} />
          ))}
          {moreFiles > 0 ? (
            <li className={MOCHA_LABEL}>{gt`+ ${{ count: moreFiles }} more`}</li>
          ) : null}
        </ul>
      )}
      {warning ? (
        <WarnForm clash={clash} threads={threads} onClose={() => setWarning(false)} />
      ) : (
        <div className="flex flex-wrap items-center gap-(--mocha-space-row) pointer-coarse:*:h-9">
          <Button size="xs" variant="outline" onClick={() => openSideBySide(threads)}>
            <T>Open side by side</T>
          </Button>
          {canOperate ? (
            <Button size="xs" variant="outline" onClick={() => setWarning(true)}>
              {threads.length > 2 ? gt`Warn all ${{ count: threads.length }}` : gt`Warn both`}
            </Button>
          ) : null}
          <Button
            size="xs"
            variant="ghost"
            onClick={() => props.onDismissedChange(!props.dismissed)}
          >
            {props.dismissed ? <T>Restore</T> : <T>Dismiss</T>}
          </Button>
        </div>
      )}
    </li>
  );
}

/** Threads whose edits will meet: the same lines, the same file, or one folder. Else nothing. */
export function MochaClashes(props: {
  readonly threads: ReadonlyArray<MochaHomeThread>;
  readonly now: number;
}) {
  const gt = useGT();
  const projects = deriveClashFolders(props.threads, props.now);
  const { clashes, scanning, refresh } = useClashScan(projects);
  const [dismissed, setDismissed] = useLocalStorage(
    DISMISSED_CLASHES_STORAGE_KEY,
    NO_DISMISSED,
    DismissedClashesSchema,
  );
  const [showsDismissed, setShowsDismissed] = useState(false);

  const threadsByKey = new Map(props.threads.map((thread) => [thread.key, thread]));
  const folders = projects.flat();
  const openKeys = new Set(folders.flatMap((folder) => folder.threadKeys));
  const activeKeys = new Set(folders.flatMap((folder) => folder.activeKeys));
  // A thread that settled or stopped since the scan takes its clash away at once.
  const rows = clashes.flatMap((clash) => {
    const live = clash.kind === "folder" ? activeKeys : openKeys;
    const threads = clash.threadKeys.flatMap((key) => {
      const thread = live.has(key) ? threadsByKey.get(key) : undefined;
      return thread === undefined ? [] : [thread];
    });
    return threads.length < 2
      ? []
      : [{ clash, threads, isDismissed: isClashDismissed(clash, dismissed) }];
  });
  const open = rows.filter((row) => !row.isDismissed);
  const hiddenCount = rows.length - open.length;
  const shown = showsDismissed ? rows : open;
  if (rows.length === 0) return null;

  const setRowDismissed = (clash: Clash, next: boolean) => {
    if (next) {
      setDismissed((current) => dismissClash(current, clash));
      return;
    }
    setDismissed((current) => restoreClash(current, clash.id));
  };
  const dismiss = (clash: Clash) => {
    setRowDismissed(clash, true);
    const toast = toastManager.add({
      type: "info",
      title: gt`Clash dismissed`,
      description: gt`It comes back if the threads overlap somewhere new.`,
      actionProps: {
        children: gt`Undo`,
        onClick: () => {
          toastManager.close(toast);
          setRowDismissed(clash, false);
        },
      },
    });
  };

  return (
    <section aria-labelledby="mocha-clashes" className={MOCHA_SECTION}>
      <div className={MOCHA_SECTION_HEADER}>
        <MochaSectionLabel id="mocha-clashes">
          {gt`Clashes · ${{ count: open.length }}`}
        </MochaSectionLabel>
        <div className="flex items-center gap-(--mocha-space-plate)">
          {hiddenCount > 0 ? (
            <button
              type="button"
              onClick={() => setShowsDismissed(!showsDismissed)}
              className={MOCHA_LINK}
            >
              {showsDismissed ? (
                <T>Hide dismissed</T>
              ) : (
                gt`Show ${{ count: hiddenCount }} dismissed`
              )}
            </button>
          ) : null}
          <button type="button" disabled={scanning} onClick={refresh} className={MOCHA_LINK}>
            {scanning ? <T>Checking…</T> : <T>Refresh</T>}
          </button>
        </div>
      </div>
      {shown.length === 0 ? null : (
        <ul className="grid min-w-0 grid-cols-1 rounded-(--radius) bg-card py-(--mocha-space-mark)">
          {shown.map(({ clash, threads, isDismissed }) => (
            <ClashRow
              key={clash.id}
              clash={clash}
              threads={threads}
              dismissed={isDismissed}
              onDismissedChange={(next) => (next ? dismiss(clash) : setRowDismissed(clash, false))}
            />
          ))}
        </ul>
      )}
    </section>
  );
}
