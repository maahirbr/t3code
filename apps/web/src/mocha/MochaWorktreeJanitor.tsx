import { scopedProjectKey } from "@t3tools/client-runtime/environment";
import { thrownErrorMessage } from "@t3tools/client-runtime/errors";
import { squashAtomCommandFailure } from "@t3tools/client-runtime/state/runtime";
import { AuthSourceControlWriteScope, type EnvironmentId, type ThreadId } from "@t3tools/contracts";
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
import { m } from "../i18n/messages";
import { readThreadShell, useProjects, useThreadShells } from "../state/entities";
import { orchestrationEnvironment } from "../state/orchestration";
import { readEnvironmentScope } from "../state/session";
import { useAtomCommand } from "../state/use-atom-command";
import { useAtomQueryRunner } from "../state/use-atom-query-runner";
import { vcsEnvironment } from "../state/vcs";
import { MochaSectionLabel } from "./MochaSectionLabel";
import {
  collectStaleWorktrees,
  defaultSelectedKeys,
  isStaleJanitorRow,
  janitorAttachedThread,
  recheckJanitorRow,
  sortJanitorRows,
  toJanitorRow,
  WORKTREE_STALE_AFTER_DAYS,
  type JanitorCheck,
  type JanitorListing,
  type JanitorRow,
  type WorktreeKeepReason,
} from "./worktreeJanitor.logic";
import { closeWorktreeJanitor, useWorktreeJanitorOpen } from "./worktreeJanitorOpen";

const ALL_PROJECTS = "all";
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
} as const satisfies Record<WorktreeKeepReason, string>;

interface JanitorTarget {
  readonly key: string;
  readonly environmentId: EnvironmentId;
  readonly cwd: string;
  readonly name: string;
}

type Phase = "scanning" | "list" | "confirm" | "removing";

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
      <span className="font-mono text-2xs tabular-nums text-muted-foreground">
        {gt`${plural(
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
  const shells = useThreadShells();
  const listWorktrees = useAtomCommand(vcsEnvironment.listWorktrees, { reportFailure: false });
  const removeWorktree = useAtomCommand(vcsEnvironment.removeWorktree, { reportFailure: false });
  const loadThreadIds = useAtomQueryRunner(orchestrationEnvironment.worktreeThreadIds, {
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

  // Read at call time: a thread may start between the scan and the confirm.
  const checkFor = (
    environmentId: EnvironmentId,
    threadIds: ReadonlyArray<ThreadId>,
  ): JanitorCheck => ({
    attachedThreads: threadIds.map((threadId) =>
      janitorAttachedThread(threadId, readThreadShell({ environmentId, threadId })),
    ),
    projectRoots: projects
      .filter((project) => project.environmentId === environmentId)
      .map((project) => project.workspaceRoot),
    nowMs: currentTimeMs(),
  });

  const scan = async (nextScope: string) => {
    const scanned = targets.filter(
      (target) => nextScope === ALL_PROJECTS || target.key === nextScope,
    );
    const errors: string[] = [];
    const listings: JanitorListing[] = [];
    await Promise.all(
      scanned.map(async (target) => {
        const result = await listWorktrees({
          environmentId: target.environmentId,
          input: { cwd: target.cwd },
        });
        if (result._tag !== "Success") {
          const reason =
            thrownErrorMessage(squashAtomCommandFailure(result), m) ?? gt`Unknown error`;
          errors.push(gt`Could not list worktrees for ${{ project: target.name }}: ${{ reason }}`);
          return;
        }
        listings.push({
          environmentId: target.environmentId,
          cwd: target.cwd,
          projectName: target.name,
          canRemove: readEnvironmentScope(target.environmentId, AuthSourceControlWriteScope),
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
    const scannedRows = sortJanitorRows(built.filter(isStaleJanitorRow));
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
    try {
      for (const row of selectedRows) {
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
          errors.set(
            row.key,
            thrownErrorMessage(squashAtomCommandFailure(result), m) ?? gt`Unknown error`,
          );
        }
      }
    } finally {
      setRows(sortJanitorRows([...nextRows.values()]));
      setSelected(new Set());
      setRowErrors(errors);
      setRemovedCount(removed);
      setPhase("list");
      props.onRemovingChange(false);
    }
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
          {gt`Worktrees untouched for ${{ days: WORKTREE_STALE_AFTER_DAYS }} days or more. Ones with uncommitted changes, unpushed commits, or a running thread are kept.`}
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
