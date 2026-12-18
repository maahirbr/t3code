import { executeAtomQuery } from "@t3tools/client-runtime/state/runtime";
import { AuthFilesystemWriteScope } from "@t3tools/contracts";
import { T, useGT } from "gt-react";
import { useState, type Ref } from "react";

import { cn } from "../lib/utils";
import { appAtomRegistry } from "../rpc/atomRegistry";
import { useProjects } from "../state/entities";
import { useFilesystemReadAccess } from "../state/filesystem";
import { projectEnvironment } from "../state/projects";
import { useEnvironmentQuery } from "../state/query";
import { useEnvironmentScope } from "../state/session";
import { useAtomCommand } from "../state/use-atom-command";
import {
  MOCHA_MONO_LABEL,
  MOCHA_SECTION,
  MOCHA_SECTION_HEADER,
  MochaSectionLabel,
} from "./MochaSectionLabel";
import {
  ACTIVE_PRIORITIES_PATH,
  activePrioritiesPreview,
  appendToQuickLog,
  dailyNotePath,
  dailyNotePreview,
  findVaultProject,
  latestQuickLogItems,
  QUICK_LOG_PATH,
  quickLogEntry,
} from "./vaultInbox.logic";

type Tab = "priorities" | "today" | "inbox";

/** Stable keys for lines that may repeat: the text plus its occurrence number. */
function withKeys<V>(values: ReadonlyArray<V>, base: (value: V) => string) {
  const seen = new Map<string, number>();
  return values.map((value) => {
    const text = base(value);
    const count = (seen.get(text) ?? 0) + 1;
    seen.set(text, count);
    return { value, key: `${text}#${count}` };
  });
}
type CaptureState = "idle" | "saving" | "captured" | "failed";

/** Obsidian quick capture into Quick Log, plus a peek at today's note and the inbox. */
export function VaultInboxPanel({
  inputRef,
  now,
}: {
  readonly inputRef: Ref<HTMLInputElement>;
  /** Epoch ms from Home's minute tick. */
  readonly now: number;
}) {
  const gt = useGT();
  const project = findVaultProject(useProjects());
  const environmentId = project?.environmentId ?? null;
  const access = useFilesystemReadAccess(environmentId);
  const canWrite = useEnvironmentScope(environmentId, AuthFilesystemWriteScope);
  const canRead = project !== null && access.canReadFiles;
  const [tab, setTab] = useState<Tab>("priorities");
  const [draft, setDraft] = useState("");
  const [capture, setCapture] = useState<CaptureState>("idle");
  const writeFile = useAtomCommand(projectEnvironment.writeFile, { reportFailure: false });

  // Follows Home's minute tick, so the note turns over at local midnight.
  const todayPath = dailyNotePath(new Date(now));
  const readAtom = (relativePath: string) =>
    project && canRead
      ? projectEnvironment.readFile({
          environmentId: project.environmentId,
          input: { cwd: project.workspaceRoot, relativePath, allowMissing: true },
        })
      : null;
  const quickLog = useEnvironmentQuery(readAtom(QUICK_LOG_PATH));
  const today = useEnvironmentQuery(tab === "today" ? readAtom(todayPath) : null);
  const priorities = useEnvironmentQuery(
    tab === "priorities" ? readAtom(ACTIVE_PRIORITIES_PATH) : null,
  );

  if (project === null) {
    return (
      <section aria-labelledby="mocha-vault" className={MOCHA_SECTION}>
        <MochaSectionLabel id="mocha-vault">
          <T>Vault</T>
        </MochaSectionLabel>
        <p className="text-xs text-muted-foreground">
          <T>Add Obsidian Vault as a project to enable quick capture & daily peek</T>
        </p>
      </section>
    );
  }

  const submit = async () => {
    const entry = quickLogEntry(draft, new Date());
    if (entry === null || capture === "saving") return;
    const atom = readAtom(QUICK_LOG_PATH);
    if (atom === null) return;
    setCapture("saving");
    // Read fresh: Obsidian or the phone bot may have written since the panel last read it.
    const current = await executeAtomQuery(appAtomRegistry, atom, {
      label: "Read Quick Log",
      refresh: true,
      reportFailure: false,
    });
    if (current._tag === "Failure" || current.value.truncated || current.value.readOnly) {
      setCapture("failed");
      return;
    }
    const existing = current.value.exists === false ? null : current.value.contents;
    const written = await writeFile({
      environmentId: project.environmentId,
      input: {
        cwd: project.workspaceRoot,
        relativePath: QUICK_LOG_PATH,
        contents: appendToQuickLog(existing, entry),
      },
    });
    if (written._tag !== "Success") {
      setCapture("failed");
      return;
    }
    setDraft("");
    setCapture("captured");
    quickLog.refresh();
    window.setTimeout(() => setCapture((state) => (state === "captured" ? "idle" : state)), 2400);
  };

  const status =
    capture === "captured"
      ? gt`Captured`
      : capture === "failed"
        ? gt`Not saved`
        : capture === "saving"
          ? gt`Saving`
          : "↵";
  const inboxItems =
    quickLog.data && quickLog.data.exists !== false
      ? latestQuickLogItems(quickLog.data.contents)
      : [];
  const noteLines =
    today.data && today.data.exists !== false ? dailyNotePreview(today.data.contents) : null;
  const prioritySections =
    priorities.data && priorities.data.exists !== false
      ? activePrioritiesPreview(priorities.data.contents)
      : null;
  const unreadable = !access.isPending && !access.canReadFiles;

  return (
    <section aria-labelledby="mocha-vault" className={MOCHA_SECTION}>
      <div className={MOCHA_SECTION_HEADER}>
        <MochaSectionLabel id="mocha-vault">
          <T>Vault</T>
        </MochaSectionLabel>
        <div role="tablist" aria-label={gt`Vault peek`} className="flex gap-(--mocha-space-plate)">
          {(["priorities", "today", "inbox"] as const).map((value) => (
            <button
              key={value}
              type="button"
              role="tab"
              aria-selected={tab === value}
              onClick={() => setTab(value)}
              className={cn(
                MOCHA_MONO_LABEL,
                "cursor-pointer rounded-sm outline-none transition-colors duration-200 hover:text-foreground focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-ring",
                tab === value && "text-foreground",
              )}
            >
              {value === "priorities" ? (
                <T>Priorities</T>
              ) : value === "today" ? (
                <T>Today</T>
              ) : (
                <T>Inbox</T>
              )}
            </button>
          ))}
        </div>
      </div>

      <form
        className="flex h-8 items-center gap-(--mocha-space-row) rounded-(--control-radius) bg-card px-(--mocha-space-body) focus-within:ring-1 focus-within:ring-inset focus-within:ring-ring/70"
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
      >
        <input
          ref={inputRef}
          data-mocha-sensitive={draft === "" ? undefined : ""}
          value={draft}
          disabled={!canWrite || unreadable}
          onChange={(event) => {
            setDraft(event.currentTarget.value);
            if (capture !== "saving") setCapture("idle");
          }}
          onKeyDown={(event) => {
            if (event.key === "Escape") event.currentTarget.blur();
          }}
          placeholder={gt`Park a thought in Quick Log…`}
          aria-label={gt`Quick capture to Obsidian Inbox`}
          className="min-w-0 flex-1 bg-transparent font-mono text-xs text-foreground outline-none placeholder:text-placeholder disabled:cursor-not-allowed"
        />
        <span
          aria-live="polite"
          className={cn(
            MOCHA_MONO_LABEL,
            "shrink-0",
            capture === "captured" && "text-foreground",
            capture === "failed" && "text-destructive",
          )}
        >
          {status}
        </span>
      </form>

      <div
        role="tabpanel"
        data-mocha-sensitive=""
        className="max-h-56 overflow-y-auto text-xs leading-5"
      >
        {unreadable ? (
          <p className="text-muted-foreground">
            {access.error ?? gt`This connection cannot read host files.`}
          </p>
        ) : tab === "priorities" ? (
          prioritySections === null || prioritySections.length === 0 ? (
            <p className="text-muted-foreground">
              {priorities.isPending ? (
                <T>Loading…</T>
              ) : prioritySections === null ? (
                <T>No Active Priorities.md in the vault</T>
              ) : (
                <T>Nothing open</T>
              )}
            </p>
          ) : (
            <div className="grid gap-(--mocha-space-body)">
              {withKeys(prioritySections, (section) => section.heading ?? "").map(
                ({ value: section, key }) => (
                  <div key={key} className="grid gap-(--mocha-space-mark)">
                    {section.heading ? <p className={MOCHA_MONO_LABEL}>{section.heading}</p> : null}
                    <ul className="grid gap-(--mocha-space-mark)">
                      {withKeys(section.items, (item) => item).map(
                        ({ value: item, key: itemKey }) => (
                          <li
                            key={itemKey}
                            className="relative line-clamp-2 pl-3 text-foreground before:absolute before:left-0 before:text-muted-foreground before:content-['·']"
                          >
                            {item}
                          </li>
                        ),
                      )}
                    </ul>
                  </div>
                ),
              )}
            </div>
          )
        ) : tab === "inbox" ? (
          inboxItems.length === 0 ? (
            <p className="text-muted-foreground">
              <T>Inbox is empty</T>
            </p>
          ) : (
            <ul className="grid gap-(--mocha-space-row)">
              {withKeys(inboxItems, (item) => item).map(({ value, key }) => (
                <li key={key} className="line-clamp-2 text-foreground">
                  {value}
                </li>
              ))}
            </ul>
          )
        ) : noteLines === null ? (
          <p className="text-muted-foreground">
            {today.isPending ? <T>Loading…</T> : <T>No daily note yet</T>}
          </p>
        ) : (
          <div className="grid gap-(--mocha-space-mark)">
            {withKeys(noteLines, (line) => `${line.kind}:${line.text}`).map(
              ({ value: line, key }) =>
                line.kind === "heading" ? (
                  <p
                    key={key}
                    className={cn(MOCHA_MONO_LABEL, "mt-(--mocha-space-row) first:mt-0")}
                  >
                    {line.text}
                  </p>
                ) : (
                  <p
                    key={key}
                    className={cn(
                      "text-foreground",
                      line.kind === "bullet" &&
                        "relative pl-3 before:absolute before:left-0 before:text-muted-foreground before:content-['·']",
                      line.kind === "bullet" && line.depth > 0 && "ml-3 text-muted-foreground",
                    )}
                  >
                    {line.text}
                  </p>
                ),
            )}
          </div>
        )}
      </div>
    </section>
  );
}
