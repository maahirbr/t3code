import { useAtomValue } from "@effect/atom-react";
import { scopeProjectRef } from "@t3tools/client-runtime/environment";
import type { ProjectReadFileResult } from "@t3tools/contracts";
import { AsyncResult, Atom } from "effect/reactivity";
import { msg, part, plural, T, useGT, Var } from "gt-react";
import { ChevronRightIcon, SquarePenIcon } from "lucide-react";

import { useComposerDraftStore } from "~/composerDraftStore";
import { useNewThreadHandler } from "~/hooks/useHandleNewThread";
import { m } from "~/i18n/messages";
import { useProjects } from "~/state/entities";
import { useFilesystemReadAccess } from "~/state/filesystem";
import { projectEnvironment } from "~/state/projects";
import { DialogWindow } from "../DialogWindow";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from "../ui/collapsible";
import {
  Dialog,
  DialogDescription,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "../ui/dialog";
import { toastManager } from "../ui/toast";
import {
  closeSkillCandidates,
  MOCHA_PROJECT_ID,
  MOCHA_WORKSPACE_ROOT,
  parseSkillCandidates,
  SKILL_CANDIDATES_PATH,
  skillCandidatesDialogOpenAtom,
  skillCreatorPrompt,
  type SkillCandidate,
} from "./skillCandidates.logic";

const IDLE_READ_ATOM = Atom.make(AsyncResult.initial<ProjectReadFileResult, never>(false));

export function SkillCandidatesDialogHost() {
  const open = useAtomValue(skillCandidatesDialogOpenAtom);
  if (!open) return null;
  return (
    <DialogWindow onWindowClosed={closeSkillCandidates}>
      <SkillCandidatesDialog />
    </DialogWindow>
  );
}

function useMochaProject() {
  const projects = useProjects();
  return (
    projects.find((project) => project.id === MOCHA_PROJECT_ID) ??
    projects.find((project) => project.workspaceRoot === MOCHA_WORKSPACE_ROOT) ??
    null
  );
}

function SkillCandidatesDialog() {
  const gt = useGT();
  const project = useMochaProject();
  const access = useFilesystemReadAccess(project?.environmentId ?? null);
  const read = useAtomValue(
    project && access.canReadFiles
      ? projectEnvironment.readFile({
          environmentId: project.environmentId,
          input: {
            cwd: project.workspaceRoot,
            relativePath: SKILL_CANDIDATES_PATH,
            allowMissing: true,
          },
        })
      : IDLE_READ_ATOM,
  );
  const newThread = useNewThreadHandler();

  const file = AsyncResult.getOrElse(read, () => null);
  const report = file && file.exists !== false ? parseSkillCandidates(file.contents) : null;
  const unparsable = file !== null && file.exists !== false && report === null;
  const isPending = access.isPending || read.waiting;

  const makeSkill = async (candidate: SkillCandidate) => {
    if (!project) return;
    const prompt = skillCreatorPrompt(candidate);
    const opened = await newThread(scopeProjectRef(project.environmentId, project.id), {
      prompt,
    }).catch(() => null);
    if (opened === null) {
      toastManager.add({ type: "error", title: m(msg("Could not open a Mocha draft")) });
      return;
    }
    closeSkillCandidates();
    if (useComposerDraftStore.getState().getComposerDraft(opened.draftId)?.prompt !== prompt) {
      toastManager.add({
        type: "warning",
        title: m(msg("The Mocha draft already had text")),
        description: m(msg("Your text was kept. Clear the draft, then try again.")),
      });
    }
  };

  return (
    <Dialog open onOpenChange={(next) => (next ? undefined : closeSkillCandidates())}>
      <DialogPopup className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>
            <T>Skill candidates</T>
          </DialogTitle>
          <DialogDescription>
            {report ? (
              <T>
                Generated <Var>{report.generated}</Var> from <Var>{report.prompts_read}</Var>{" "}
                prompts over the last <Var>{report.days}</Var> days.
              </T>
            ) : (
              <T>Requests you repeat, found by the weekly skill miner.</T>
            )}
          </DialogDescription>
        </DialogHeader>
        <DialogPanel>
          {project === null ? (
            <p className="text-sm text-muted-foreground">
              <T>
                Add <Var>{MOCHA_WORKSPACE_ROOT}</Var> as a project to see skill candidates.
              </T>
            </p>
          ) : !access.isPending && !access.canReadFiles ? (
            <p className="text-sm text-muted-foreground">
              {access.error ?? gt`This connection cannot read host files.`}
            </p>
          ) : isPending && file === null ? (
            <p className="text-sm text-muted-foreground">
              <T>Loading…</T>
            </p>
          ) : unparsable ? (
            <p className="text-sm text-destructive-foreground">
              <T>
                <Var>{SKILL_CANDIDATES_PATH}</Var> is not a skill miner report.
              </T>
            </p>
          ) : file === null && read._tag === "Failure" ? (
            <p className="text-sm text-destructive-foreground">
              <T>
                Could not read <Var>{SKILL_CANDIDATES_PATH}</Var>.
              </T>
            </p>
          ) : !report || report.candidates.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              <T>No candidates yet. The skill miner runs on Sundays at 05:00.</T>
            </p>
          ) : (
            <ul className="m-0 list-none space-y-3 p-0">
              {report.candidates.map((candidate) => (
                <CandidateRow
                  key={candidate.name}
                  candidate={candidate}
                  onMakeSkill={() => void makeSkill(candidate)}
                />
              ))}
            </ul>
          )}
        </DialogPanel>
      </DialogPopup>
    </Dialog>
  );
}

function CandidateRow({
  candidate,
  onMakeSkill,
}: {
  readonly candidate: SkillCandidate;
  readonly onMakeSkill: () => void;
}) {
  const gt = useGT();
  const count = candidate.count;
  const exampleCount = candidate.examples.length;
  return (
    <li className="list-none rounded-lg border border-border/70 p-3">
      <div className="flex min-w-0 items-center gap-2">
        <span className="min-w-0 truncate font-mono text-sm font-medium text-foreground">
          {candidate.name}
        </span>
        <Badge variant="secondary" size="sm">
          {gt`asked ${plural({ count }, { one: "once", other: part`${{ count }}x` })}`}
        </Badge>
        <Button size="xs" variant="outline" className="ml-auto" onClick={onMakeSkill}>
          <SquarePenIcon aria-hidden />
          <T>Make this a skill</T>
        </Button>
      </div>
      <p className="mt-2 text-sm text-foreground">{candidate.summary}</p>
      <p className="mt-1 text-xs text-muted-foreground">{candidate.trigger}</p>
      {candidate.projects.length > 0 ? (
        <div className="mt-2 flex flex-wrap gap-1">
          {candidate.projects.map((name) => (
            <Badge key={name} variant="outline" size="sm">
              {name}
            </Badge>
          ))}
        </div>
      ) : null}
      {candidate.examples.length > 0 ? (
        <Collapsible className="mt-2">
          <CollapsibleTrigger className="group flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground">
            <ChevronRightIcon
              aria-hidden
              className="size-3 transition-transform group-data-panel-open:rotate-90"
            />
            {gt`${plural({ count: exampleCount }, { one: part`${{ count: exampleCount }} example`, other: part`${{ count: exampleCount }} examples` })}`}
          </CollapsibleTrigger>
          <CollapsiblePanel>
            <ul className="mt-1.5 list-disc space-y-1 pl-5 text-xs text-muted-foreground">
              {candidate.examples.map((example) => (
                <li key={example}>{example}</li>
              ))}
            </ul>
          </CollapsiblePanel>
        </Collapsible>
      ) : null}
    </li>
  );
}
