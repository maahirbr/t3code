import { useAtomValue } from "@effect/atom-react";
import { scopedProjectKey } from "@t3tools/client-runtime/environment";
import { thrownErrorMessage } from "@t3tools/client-runtime/errors";
import {
  presentThreadShell,
  type EnvironmentThreadShell,
} from "@t3tools/client-runtime/state/models";
import { squashAtomCommandFailure } from "@t3tools/client-runtime/state/runtime";
import { AuthSourceControlWriteScope } from "@t3tools/contracts/auth";
import type { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { FILESYSTEM_METADATA_BATCH_LIMIT } from "@t3tools/contracts/filesystem";
import type { VcsRef } from "@t3tools/contracts/git";
import { WS_METHODS } from "@t3tools/contracts/rpc";
import { msg, part, plural, T, useGT, useMessages } from "gt-react";
import { useEffect, useEffectEvent, useState } from "react";

import { Button } from "../components/ui/button";
import { Checkbox } from "../components/ui/checkbox";
import {
  Dialog,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "../components/ui/dialog";
import {
  Select,
  SelectItem,
  SelectPopup,
  SelectTrigger,
  SelectValue,
} from "../components/ui/select";
import { readThreadShell, useProjects } from "../state/entities";
import { environmentThreadShells } from "../state/threads";
import { filesystemEnvironment } from "../state/filesystem";
import { orchestrationEnvironment } from "../state/orchestration";
import { reviewEnvironment } from "../state/review";
import { readEnvironmentScope } from "../state/session";
import { useAtomCommand } from "../state/use-atom-command";
import { useAtomQueryRunner } from "../state/use-atom-query-runner";
import { vcsEnvironment } from "../state/vcs";
import { MochaSectionLabel } from "./MochaSectionLabel";
import {
  collectStaleWorktrees,
  defaultSelectedKeys,
  isLinkedWorktreeGitEntry,
  isMissingRpcMethod,
  isStaleJanitorRow,
  janitorAttachedThread,
  janitorWorktreeKey,
  mapWithLimit,
  readAheadCount,
  readThreadFamilies,
  recheckJanitorRow,
  recheckReducedRow,
  REDUCED_STATUS_CONCURRENCY,
  reducedDirty,
  sortJanitorRows,
  threadIdleDays,
  toJanitorRow,
  toReducedJanitorRow,
  WORKTREE_STALE_AFTER_DAYS,
  worktreeGitEntryPath,
  worktreesFromRefs,
  type JanitorCheck,
  type JanitorListing,
  type JanitorRow,
  type ReducedGitFacts,
  type ReducedJanitorTarget,
  type RefWorktree,
  type WorktreeKeepReason,
} from "./worktreeJanitor.logic";
import { closeWorktreeJanitor, useWorktreeJanitorOpen } from "./worktreeJanitorOpen";

const ALL_PROJECTS = "all";
const REF_PAGE_SIZE = 200;
const MAX_REF_PAGES = 25;
const currentTimeMs = () => Date.now();

const KEEP_REASON_LABELS = {
  dirty: msg("Uncommitted changes"),
  "status-unknown": msg("Could not read its changes"),
  unpushed: msg("Unpushed commits"),
  "push-state-unknown": msg("Could not tell if its commits are pushed"),
  "running-thread": msg("A thread is running in it"),
  "recently-used": msg("Used since the scan"),
  "task-folder": msg("Part of a thread's task folder"),
  "project-root": msg("A project uses this folder"),
  "no-permission": msg("This connection cannot remove worktrees"),
  "idle-unknown": msg("No thread shows when it was last used"),
} as const satisfies Record<WorktreeKeepReason, string>;

interface JanitorTarget {
  readonly key: string;
  readonly environmentId: EnvironmentId;
  readonly cwd: string;
  readonly name: string;
}

type Phase = "scanning" | "list" | "confirm" | "removing";

/** Shells of attached threads this client has not loaded, read from their families. */
type FamilyShells = ReadonlyMap<string, EnvironmentThreadShell | null>;

function JanitorRowView(props: {
  readonly row: JanitorRow;
  readonly selected: boolean;
  readonly error: string | null;
  readonly disabled: boolean;
  readonly onSelectedChange: (selected: boolean) => void;
}) {
  const gt = useGT();
  const resolve = useMessages();
  const { row } = props;
  const kept = row.keepReasons.length > 0;
  const threads = row.attachedThreads;
  return (
    <li className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-start gap-x-(--mocha-space-row) gap-y-0.5 py-1.5">
      <Checkbox
        className="mt-0.5"
        checked={props.selected}
        disabled={kept || props.disabled}
        onCheckedChange={(checked) => props.onSelectedChange(checked === true)}
        aria-label={gt`Remove ${{ path: row.worktree.path }}`}
      />
      <div className="grid min-w-0 gap-0.5">
        <span className="truncate font-mono text-xs text-foreground">
          {row.worktree.branch ?? gt`Detached HEAD`}
        </span>
        <span className="font-mono text-2xs break-all text-muted-foreground">
          {row.worktree.path}
        </span>
        {threads.length > 0 ? (
          <span className="text-2xs text-muted-foreground">
            {gt`${plural(
              { count: threads.length },
              {
                one: part`${{ count: threads.length }} thread attached`,
                other: part`${{ count: threads.length }} threads attached`,
              },
            )}`}
            {threads.some((thread) => thread.title.length > 0)
              ? ` · ${threads
                  .map((thread) => thread.title)
                  .filter((title) => title.length > 0)
                  .join(", ")}`
              : null}
          </span>
        ) : null}
        {kept ? (
          <span className="text-2xs text-warning">
            {row.keepReasons.map((reason) => resolve(KEEP_REASON_LABELS[reason])).join(" · ")}
          </span>
        ) : null}
        {props.error === null ? null : (
          <span role="alert" className="text-2xs text-destructive">
            {props.error}
          </span>
        )}
      </div>
      <span className="text-xs tabular-nums text-muted-foreground">
        {row.idleDays === null
          ? gt`Idle time unknown`
          : gt`${plural(
              { count: row.idleDays },
              {
                one: part`Idle ${{ count: row.idleDays }} day`,
                other: part`Idle ${{ count: row.idleDays }} days`,
              },
            )}`}
      </span>
    </li>
  );
}

function JanitorContent(props: { readonly onRemovingChange: (removing: boolean) => void }) {
  const gt = useGT();
  const projects = useProjects();
  const m = useMessages();
  const shells = useAtomValue(environmentThreadShells.quietThreadShellsAtom);
  const listWorktrees = useAtomCommand(vcsEnvironment.listWorktrees, { reportFailure: false });
  const removeWorktree = useAtomCommand(vcsEnvironment.removeWorktree, { reportFailure: false });
  const readRefs = useAtomCommand(vcsEnvironment.readRefs, { reportFailure: false });
  const refreshStatus = useAtomCommand(vcsEnvironment.refreshStatus, { reportFailure: false });
  const loadThreadIds = useAtomQueryRunner(orchestrationEnvironment.worktreeThreadIds, {
    reportFailure: false,
    refresh: true,
  });
  const loadThreadFamily = useAtomQueryRunner(orchestrationEnvironment.threadFamily, {
    reportFailure: false,
    refresh: true,
  });
  const loadTaskFolder = useAtomQueryRunner(filesystemEnvironment.taskFolder, {
    reportFailure: false,
    refresh: true,
  });
  const loadMetadata = useAtomQueryRunner(filesystemEnvironment.getMetadata, {
    reportFailure: false,
    refresh: true,
  });
  const loadBranchCommits = useAtomQueryRunner(reviewEnvironment.branchCommits, {
    reportFailure: false,
    refresh: true,
  });

  const [scope, setScope] = useState(ALL_PROJECTS);
  const [phase, setPhase] = useState<Phase>("scanning");
  const [rows, setRows] = useState<ReadonlyArray<JanitorRow>>([]);
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [scanErrors, setScanErrors] = useState<ReadonlyArray<string>>([]);
  const [rowErrors, setRowErrors] = useState<ReadonlyMap<string, string>>(new Map());
  const [removedCount, setRemovedCount] = useState(0);
  const [reducedScan, setReducedScan] = useState(false);

  const targets: JanitorTarget[] = [];
  const seenTargets = new Set<string>();
  for (const project of projects) {
    if (project.archivedAt || project.isScratch) continue;
    const key = scopedProjectKey({ environmentId: project.environmentId, projectId: project.id });
    const rootKey = `${project.environmentId}\u0000${project.workspaceRoot}`;
    if (seenTargets.has(rootKey)) continue;
    seenTargets.add(rootKey);
    targets.push({
      key,
      environmentId: project.environmentId,
      cwd: project.workspaceRoot,
      name: project.title,
    });
  }

  // Read at call time: a thread may start between the scan and the confirm. A loaded shell is
  // live, so it wins over a family row.
  const checkFor = (
    environmentId: EnvironmentId,
    threadIds: ReadonlyArray<ThreadId>,
    family: FamilyShells = new Map(),
  ): JanitorCheck => ({
    attachedThreads: threadIds.map((threadId) =>
      janitorAttachedThread(
        threadId,
        readThreadShell({ environmentId, threadId }) ?? family.get(threadId) ?? null,
      ),
    ),
    projectRoots: projects
      .filter((project) => project.environmentId === environmentId)
      .map((project) => project.workspaceRoot),
    nowMs: currentTimeMs(),
  });

  const failureReason = (result: Parameters<typeof squashAtomCommandFailure>[0]) =>
    thrownErrorMessage(squashAtomCommandFailure(result), m) ?? gt`Unknown error`;

  // The client loads no idle subagents or older settled threads; their families hold them.
  const readFamilies = (
    environmentId: EnvironmentId,
    threadIds: ReadonlyArray<ThreadId>,
  ): Promise<FamilyShells> =>
    readThreadFamilies(
      threadIds.filter((threadId) => readThreadShell({ environmentId, threadId }) === null),
      async (threadId) => {
        const result = await loadThreadFamily({ environmentId, input: { threadId } });
        return result._tag === "Success"
          ? result.value.threads.map((row) => presentThreadShell(environmentId, row))
          : null;
      },
    );

  /** The paths that are linked worktrees now, or why that could not be read. */
  const readLinkedPaths = async (
    environmentId: EnvironmentId,
    paths: ReadonlyArray<string>,
  ): Promise<ReadonlySet<string> | string> => {
    const linked = new Set<string>();
    for (let start = 0; start < paths.length; start += FILESYSTEM_METADATA_BATCH_LIMIT) {
      const batch = paths.slice(start, start + FILESYSTEM_METADATA_BATCH_LIMIT);
      const result = await loadMetadata({
        environmentId,
        input: { paths: batch.map(worktreeGitEntryPath) },
      });
      if (result._tag !== "Success") return failureReason(result);
      batch.forEach((path, index) => {
        if (isLinkedWorktreeGitEntry(result.value.entries[index])) linked.add(path);
      });
    }
    return linked;
  };

  // Servers without `vcs.listWorktrees` name linked worktrees only through the branches they hold.
  const readRefWorktrees = async (
    target: JanitorTarget,
  ): Promise<ReadonlyArray<RefWorktree> | string> => {
    const refs: VcsRef[] = [];
    let cursor: number | null = null;
    for (let page = 0; page < MAX_REF_PAGES; page += 1) {
      const result = await readRefs({
        environmentId: target.environmentId,
        input: {
          cwd: target.cwd,
          refKind: "local",
          limit: REF_PAGE_SIZE,
          ...(cursor === null ? { refresh: true } : { cursor }),
        },
      });
      if (result._tag !== "Success") return failureReason(result);
      refs.push(...result.value.refs);
      cursor = result.value.nextCursor;
      if (cursor === null) break;
    }
    const candidates = worktreesFromRefs(refs);
    const linked = await readLinkedPaths(
      target.environmentId,
      candidates.map((candidate) => candidate.path),
    );
    if (typeof linked === "string") return linked;
    return candidates.filter((candidate) => linked.has(candidate.path));
  };

  /** Local reads only: no fetch, pull or pull request lookup. */
  const readReducedGit = async (
    environmentId: EnvironmentId,
    worktree: RefWorktree,
  ): Promise<ReducedGitFacts> => {
    const [dirty, aheadCount, inTaskFolder] = await Promise.all([
      refreshStatus({
        environmentId,
        input: { cwd: worktree.path, localOnly: true },
      }).then((result) => (result._tag === "Success" ? reducedDirty(result.value) : null)),
      readAheadCount(worktree.pushBases, async (baseRef) => {
        const result = await loadBranchCommits({
          environmentId,
          input: { cwd: worktree.path, baseRef },
        });
        return result._tag === "Success"
          ? { commitCount: result.value.commits.length, truncated: result.value.truncated }
          : null;
      }),
      loadTaskFolder({ environmentId, input: { worktreePath: worktree.path } }).then((result) =>
        result._tag === "Success" ? result.value.taskFolder !== null : null,
      ),
    ]);
    return { dirty, aheadCount, inTaskFolder };
  };

  const scan = async (nextScope: string) => {
    const scanned = targets.filter(
      (target) => nextScope === ALL_PROJECTS || target.key === nextScope,
    );
    const errors: string[] = [];
    const listings: JanitorListing[] = [];
    const reducedListings: Array<{
      readonly target: ReducedJanitorTarget;
      readonly worktrees: ReadonlyArray<RefWorktree>;
    }> = [];
    await Promise.all(
      scanned.map(async (target) => {
        const result = await listWorktrees({
          environmentId: target.environmentId,
          input: { cwd: target.cwd },
        });
        const canRemove = readEnvironmentScope(target.environmentId, AuthSourceControlWriteScope);
        if (
          result._tag !== "Success" &&
          isMissingRpcMethod(squashAtomCommandFailure(result), WS_METHODS.vcsListWorktrees)
        ) {
          const worktrees = await readRefWorktrees(target);
          if (typeof worktrees === "string") {
            errors.push(
              gt`Could not list worktrees for ${{ project: target.name }}: ${{ reason: worktrees }}`,
            );
            return;
          }
          reducedListings.push({
            target: {
              environmentId: target.environmentId,
              cwd: target.cwd,
              projectName: target.name,
              canRemove,
            },
            worktrees,
          });
          return;
        }
        if (result._tag !== "Success") {
          const reason = failureReason(result);
          errors.push(gt`Could not list worktrees for ${{ project: target.name }}: ${{ reason }}`);
          return;
        }
        listings.push({
          environmentId: target.environmentId,
          cwd: target.cwd,
          projectName: target.name,
          canRemove,
          worktrees: result.value.worktrees,
        });
      }),
    );
    const stale = collectStaleWorktrees(listings, currentTimeMs());
    const built = await Promise.all(
      stale.map(async (entry) => {
        const { environmentId, worktree } = entry;
        const result = await loadThreadIds({
          environmentId,
          input: { worktreePath: worktree.path },
        });
        // Without the server's answer, the threads this client has loaded still say which one
        // runs. Removal asks the server again and keeps the worktree if it cannot answer.
        const threadIds =
          result._tag === "Success"
            ? result.value.threadIds
            : shells
                .filter(
                  (shell) =>
                    shell.environmentId === environmentId && shell.worktreePath === worktree.path,
                )
                .map((shell) => shell.id);
        return toJanitorRow(entry, checkFor(environmentId, threadIds));
      }),
    );
    // Projects that share a repository list the same worktrees; each is read once.
    const reducedEntries = new Map<
      string,
      { readonly target: ReducedJanitorTarget; readonly worktree: RefWorktree }
    >();
    for (const { target, worktrees } of reducedListings) {
      for (const worktree of worktrees) {
        const key = janitorWorktreeKey(target.environmentId, worktree.path);
        if (!reducedEntries.has(key)) reducedEntries.set(key, { target, worktree });
      }
    }
    const withThreads = await mapWithLimit(
      [...reducedEntries.values()],
      REDUCED_STATUS_CONCURRENCY,
      async (entry) => {
        const result = await loadThreadIds({
          environmentId: entry.target.environmentId,
          input: { worktreePath: entry.worktree.path },
        });
        // Idle time comes only from threads here, so a failed lookup leaves it unknown.
        return { ...entry, threadIds: result._tag === "Success" ? result.value.threadIds : [] };
      },
    );
    const families = new Map<EnvironmentId, FamilyShells>();
    for (const environmentId of new Set(withThreads.map((entry) => entry.target.environmentId))) {
      families.set(
        environmentId,
        await readFamilies(
          environmentId,
          withThreads
            .filter((entry) => entry.target.environmentId === environmentId)
            .flatMap((entry) => entry.threadIds),
        ),
      );
    }
    // Git is read only for a row idle a week or more: any other row is kept or hidden anyway.
    const reducedRows = await mapWithLimit(
      withThreads,
      REDUCED_STATUS_CONCURRENCY,
      async ({ target, worktree, threadIds }) => {
        const check = checkFor(target.environmentId, threadIds, families.get(target.environmentId));
        const idleDays = threadIdleDays(check.attachedThreads, check.nowMs);
        const git =
          idleDays !== null && idleDays >= WORKTREE_STALE_AFTER_DAYS
            ? await readReducedGit(target.environmentId, worktree)
            : null;
        return toReducedJanitorRow(target, { ...worktree, git }, check);
      },
    );
    const scannedRows = sortJanitorRows([...built, ...reducedRows].filter(isStaleJanitorRow));
    setReducedScan(reducedListings.length > 0);
    setScanErrors(errors);
    setRows(scannedRows);
    setSelected(defaultSelectedKeys(scannedRows));
    setPhase("list");
  };

  const scanOnOpen = useEffectEvent(() => {
    void scan(ALL_PROJECTS);
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- reads the worktrees from each environment's server once when the dialog opens.
  useEffect(() => {
    // oxlint-disable-next-line react/set-state-in-effect -- State changes only after the listings arrive.
    scanOnOpen();
  }, []);

  const selectedRows = rows.filter((row) => selected.has(row.key));

  const removeSelected = async () => {
    setPhase("removing");
    props.onRemovingChange(true);
    const nextRows = new Map(rows.map((row) => [row.key, row]));
    const errors = new Map<string, string>();
    let removed = 0;
    // React Compiler cannot lower try/finally, so the cleanup rides the promise instead.
    const removeEach = async () => {
      for (const row of selectedRows) {
        if (row.reduced !== null) {
          const worktree = row.reduced;
          const { environmentId } = row;
          const recheck = await recheckReducedRow(row, worktree, {
            linked: () =>
              readLinkedPaths(environmentId, [worktree.path]).then((linked) =>
                typeof linked === "string" ? null : linked.has(worktree.path),
              ),
            git: () => readReducedGit(environmentId, worktree),
            threads: async () => {
              const occupants = await loadThreadIds({
                environmentId,
                input: { worktreePath: worktree.path },
              });
              if (occupants._tag !== "Success") return null;
              const { threadIds } = occupants.value;
              return checkFor(
                environmentId,
                threadIds,
                await readFamilies(environmentId, threadIds),
              );
            },
          });
          if (recheck.outcome === "gone") {
            nextRows.delete(row.key);
            continue;
          }
          if (recheck.outcome === "unread") {
            errors.set(
              row.key,
              recheck.what === "threads"
                ? gt`Could not check which threads use it, so it was kept.`
                : gt`Could not check the worktree again, so it was kept.`,
            );
            continue;
          }
          if (recheck.row.keepReasons.length > 0) {
            nextRows.set(row.key, recheck.row);
            continue;
          }
          const result = await removeWorktree({
            environmentId,
            input: { cwd: row.cwd, path: worktree.path },
          });
          if (result._tag === "Success") {
            nextRows.delete(row.key);
            removed += 1;
          } else {
            errors.set(row.key, failureReason(result));
          }
          continue;
        }
        // Each row is read again right before it goes: a commit made since the scan, even on a
        // detached HEAD, must keep it.
        const listed = await listWorktrees({
          environmentId: row.environmentId,
          input: { cwd: row.cwd, path: row.worktree.path },
        });
        if (listed._tag !== "Success") {
          errors.set(row.key, gt`Could not check the worktree again, so it was kept.`);
          continue;
        }
        const occupants = await loadThreadIds({
          environmentId: row.environmentId,
          input: { worktreePath: row.worktree.path },
        });
        if (occupants._tag !== "Success") {
          errors.set(row.key, gt`Could not check which threads use it, so it was kept.`);
          continue;
        }
        const rechecked = recheckJanitorRow(
          row,
          listed.value.worktrees,
          checkFor(row.environmentId, occupants.value.threadIds),
        );
        if (rechecked === null) {
          nextRows.delete(row.key);
          continue;
        }
        if (rechecked.keepReasons.length > 0) {
          nextRows.set(row.key, rechecked);
          continue;
        }
        const result = await removeWorktree({
          environmentId: row.environmentId,
          input: { cwd: row.cwd, path: row.worktree.path },
        });
        if (result._tag === "Success") {
          nextRows.delete(row.key);
          removed += 1;
        } else {
          errors.set(row.key, failureReason(result));
        }
      }
    };
    await removeEach().finally(() => {
      setRows(sortJanitorRows([...nextRows.values()]));
      setSelected(new Set());
      setRowErrors(errors);
      setRemovedCount(removed);
      setPhase("list");
      props.onRemovingChange(false);
    });
  };

  const removable = rows.filter((row) => row.keepReasons.length === 0);
  const kept = rows.filter((row) => row.keepReasons.length > 0);
  const busy = phase === "scanning" || phase === "removing";
  const scopeLabel =
    scope === ALL_PROJECTS
      ? gt`All projects`
      : (targets.find((target) => target.key === scope)?.name ?? gt`All projects`);

  const rowView = (row: JanitorRow) => (
    <JanitorRowView
      key={row.key}
      row={row}
      selected={selected.has(row.key)}
      error={rowErrors.get(row.key) ?? null}
      disabled={busy}
      onSelectedChange={(next) => {
        const updated = new Set(selected);
        if (next) updated.add(row.key);
        else updated.delete(row.key);
        setSelected(updated);
      }}
    />
  );

  if (phase === "confirm") {
    return (
      <>
        <DialogHeader>
          <DialogTitle>
            {gt`${plural(
              { count: selectedRows.length },
              {
                one: part`Remove ${{ count: selectedRows.length }} worktree?`,
                other: part`Remove ${{ count: selectedRows.length }} worktrees?`,
              },
            )}`}
          </DialogTitle>
          <DialogDescription>
            <T>
              These folders are deleted from disk. Their branches and commits stay in the
              repository.
            </T>{" "}
            <T>Files Git ignores, such as .env, are deleted too.</T>
          </DialogDescription>
        </DialogHeader>
        <DialogPanel>
          <ul className="grid gap-1">
            {selectedRows.map((row) => (
              <li key={row.key} className="break-all font-mono text-xs text-foreground">
                {row.worktree.path}
              </li>
            ))}
          </ul>
        </DialogPanel>
        {/* A fresh footer drops the list button's focus, and a double-click on that button
            must not land here as a confirm. */}
        <DialogFooter key="confirm">
          <Button variant="outline" size="sm" onClick={() => setPhase("list")}>
            <T>Back</T>
          </Button>
          <Button
            variant="destructive"
            size="sm"
            onClick={(event) => {
              if (event.detail > 1) return;
              void removeSelected();
            }}
          >
            <T>Remove</T>
          </Button>
        </DialogFooter>
      </>
    );
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle>
          <T>Clean up worktrees</T>
        </DialogTitle>
        <DialogDescription>
          {gt`Worktrees untouched for ${{ days: WORKTREE_STALE_AFTER_DAYS }} days or more can be removed. Ones with uncommitted changes, unpushed commits, a running thread, or no record of when they were last used are kept.`}
        </DialogDescription>
      </DialogHeader>
      <DialogPanel>
        <div className="flex flex-col gap-(--mocha-space-plate)">
          <Select
            value={scope}
            disabled={busy}
            onValueChange={(next) => {
              if (!next) return;
              setScope(next);
              setPhase("scanning");
              setRowErrors(new Map());
              setRemovedCount(0);
              void scan(next);
            }}
          >
            <SelectTrigger size="sm" aria-label={gt`Projects`} className="w-full sm:w-64">
              <SelectValue>
                <span className="block truncate text-xs">{scopeLabel}</span>
              </SelectValue>
            </SelectTrigger>
            <SelectPopup alignItemWithTrigger={false}>
              <SelectItem value={ALL_PROJECTS}>
                <span className="text-xs">{gt`All projects`}</span>
              </SelectItem>
              {targets.map((target) => (
                <SelectItem key={target.key} value={target.key}>
                  <span className="truncate text-xs">{target.name}</span>
                </SelectItem>
              ))}
            </SelectPopup>
          </Select>
          {reducedScan ? (
            <p className="text-xs text-muted-foreground">
              <T>
                This server does not report full worktree details, so idle time comes from the
                threads that used each worktree.
              </T>{" "}
              <T>Worktrees on a detached HEAD are not listed.</T>
            </p>
          ) : null}
          {scanErrors.map((error) => (
            <p key={error} role="alert" className="text-xs text-destructive">
              {error}
            </p>
          ))}
          {removedCount > 0 ? (
            <p role="status" className="text-xs text-muted-foreground">
              {gt`${plural(
                { count: removedCount },
                {
                  one: part`Removed ${{ count: removedCount }} worktree.`,
                  other: part`Removed ${{ count: removedCount }} worktrees.`,
                },
              )}`}
            </p>
          ) : null}
          {phase === "scanning" ? (
            <p className="text-xs text-muted-foreground">
              <T>Reading worktrees…</T>
            </p>
          ) : rows.length === 0 ? (
            <p className="text-xs text-muted-foreground">
              {gt`No worktree has been idle for ${{ days: WORKTREE_STALE_AFTER_DAYS }} days or more.`}
            </p>
          ) : (
            <>
              {removable.length > 0 ? (
                <section className="grid gap-(--mocha-space-row)">
                  <MochaSectionLabel>
                    <T>Removable</T>
                  </MochaSectionLabel>
                  <ul className="grid divide-y divide-border">{removable.map(rowView)}</ul>
                </section>
              ) : null}
              {kept.length > 0 ? (
                <section className="grid gap-(--mocha-space-row)">
                  <MochaSectionLabel>
                    <T>Kept</T>
                  </MochaSectionLabel>
                  <ul className="grid divide-y divide-border">{kept.map(rowView)}</ul>
                </section>
              ) : null}
            </>
          )}
        </div>
      </DialogPanel>
      <DialogFooter>
        <Button
          variant="outline"
          size="sm"
          disabled={phase === "removing"}
          onClick={closeWorktreeJanitor}
        >
          <T>Close</T>
        </Button>
        <Button
          variant="destructive"
          size="sm"
          disabled={busy || selectedRows.length === 0}
          onClick={() => setPhase("confirm")}
        >
          {phase === "removing"
            ? gt`Removing…`
            : gt`${plural(
                { count: selectedRows.length },
                {
                  one: part`Remove ${{ count: selectedRows.length }} worktree`,
                  other: part`Remove ${{ count: selectedRows.length }} worktrees`,
                },
              )}`}
        </Button>
      </DialogFooter>
    </>
  );
}

/** Lists worktrees idle a week or more across projects and removes the safe ones after a confirm. */
export function MochaWorktreeJanitorDialog() {
  const open = useWorktreeJanitorOpen();
  // Closing mid-removal would hide which worktrees went and which failed.
  const [removing, setRemoving] = useState(false);
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next && !removing) closeWorktreeJanitor();
      }}
    >
      <DialogPopup className="sm:max-w-2xl">
        {open ? <JanitorContent onRemovingChange={setRemoving} /> : null}
      </DialogPopup>
    </Dialog>
  );
}
