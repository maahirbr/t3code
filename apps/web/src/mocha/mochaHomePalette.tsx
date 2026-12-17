import { useNavigate } from "@tanstack/react-router";
import { msg, useMessages } from "gt-react";
import {
  EyeIcon,
  EyeOffIcon,
  FocusIcon,
  HouseIcon,
  KeyboardIcon,
  NotebookPenIcon,
  PinIcon,
  PinOffIcon,
  RepeatIcon,
  TrashIcon,
} from "lucide-react";

import { ITEM_ICON_CLASS, type CommandPaletteActionItem } from "../components/CommandPalette.logic";
import {
  clearMochaHubRoot,
  isMochaHubFolder,
  openSkillCandidates,
  sameWorkspaceRoot,
  setMochaHubRoot,
  useMochaHubRoot,
} from "./skillCandidates.logic";
import { useProjects } from "../state/entities";
import { toggleMochaBroadcast, useMochaBroadcast } from "./mochaBroadcast";
import { toggleMochaFocus, useMochaFocus } from "./mochaFocus";
import { openMochaKeybinds } from "./mochaKeybinds";
import { openWorktreeJanitor } from "./worktreeJanitorOpen";

/** Jump to Mocha Home, straight into its vault quick capture, or open Mocha keybinds. */
export function useMochaHomePaletteItems(): Array<CommandPaletteActionItem> {
  const resolve = useMessages();
  const navigate = useNavigate();
  const projects = useProjects();
  const pinnedHub = useMochaHubRoot();
  const broadcast = useMochaBroadcast();
  const focus = useMochaFocus();

  const hubActions: Array<CommandPaletteActionItem> = projects
    .filter(
      (project) =>
        !project.archivedAt &&
        !project.isScratch &&
        isMochaHubFolder(project.workspaceRoot) &&
        (pinnedHub === null || !sameWorkspaceRoot(project.workspaceRoot, pinnedHub)),
    )
    .map((project) => ({
      kind: "action",
      value: `action:mocha-pin-hub:${project.id}`,
      searchTerms: ["mocha", "hub", "pin", "workspace", project.title, project.workspaceRoot],
      title: resolve(msg("Pin Mocha hub")),
      description: project.workspaceRoot,
      descriptionBelow: true,
      icon: <PinIcon className={ITEM_ICON_CLASS} />,
      run: async () => {
        setMochaHubRoot(project.workspaceRoot);
      },
    }));

  if (pinnedHub !== null) {
    hubActions.push({
      kind: "action",
      value: "action:mocha-unpin-hub",
      searchTerms: ["mocha", "hub", "unpin", "clear", "workspace"],
      title: resolve(msg("Unpin Mocha hub")),
      description: pinnedHub,
      descriptionBelow: true,
      icon: <PinOffIcon className={ITEM_ICON_CLASS} />,
      run: async () => {
        clearMochaHubRoot();
      },
    });
  }

  return [
    {
      kind: "action",
      value: "action:mocha-home",
      searchTerms: ["mocha", "home", "needs you", "triage", "dashboard", "running"],
      title: resolve(msg("Open Mocha Home")),
      icon: <HouseIcon className={ITEM_ICON_CLASS} />,
      run: async () => {
        await navigate({ to: "/mocha" });
      },
    },
    {
      kind: "action",
      value: "action:mocha-capture",
      searchTerms: ["capture", "inbox", "obsidian", "vault", "quick log", "note", "park"],
      title: resolve(msg("Quick capture to Obsidian Inbox")),
      icon: <NotebookPenIcon className={ITEM_ICON_CLASS} />,
      run: async () => {
        await navigate({ to: "/mocha", search: { capture: true } });
      },
    },
    {
      kind: "action",
      value: "action:mocha-keybinds",
      searchTerms: ["mocha", "keybinds", "shortcuts", "keys", "hotkeys", "bindings"],
      title: resolve(msg("Mocha keybinds")),
      icon: <KeyboardIcon className={ITEM_ICON_CLASS} />,
      run: async () => {
        openMochaKeybinds();
      },
    },
    {
      kind: "action",
      value: "action:mocha-worktree-janitor",
      searchTerms: ["worktree", "worktrees", "clean", "cleanup", "janitor", "stale", "remove"],
      title: resolve(msg("Clean up worktrees")),
      icon: <TrashIcon className={ITEM_ICON_CLASS} />,
      run: async () => {
        openWorktreeJanitor();
      },
    },
    {
      kind: "action",
      value: "action:mocha-broadcast",
      searchTerms: [
        "broadcast",
        "privacy",
        "redact",
        "blur",
        "hide",
        "screen share",
        "screenshot",
        "sensitive",
        "mocha",
      ],
      title: broadcast
        ? resolve(msg("Turn off Broadcast mode"))
        : resolve(msg("Turn on Broadcast mode")),
      description: resolve(
        msg(
          "Masks emails, IPs, keys, and paths; blurs mail, hosts, and quota. The terminal and diff panels are blurred (hold to peek). Command output in chat, pull request diffs and files are not covered.",
        ),
      ),
      descriptionBelow: true,
      icon: broadcast ? (
        <EyeIcon className={ITEM_ICON_CLASS} />
      ) : (
        <EyeOffIcon className={ITEM_ICON_CLASS} />
      ),
      run: async () => {
        toggleMochaBroadcast();
      },
    },
    {
      kind: "action",
      value: "action:mocha-focus",
      searchTerms: [
        "focus",
        "mocha",
        "home",
        "needs you",
        "tunnel",
        "dopey",
        "project",
        "mute",
        "quiet",
      ],
      title: focus ? resolve(msg("Turn off Focus mode")) : resolve(msg("Turn on Focus mode")),
      description: resolve(
        msg(
          "Trims Home, narrows the sidebar to this project, mutes other threads, and hides unread dots.",
        ),
      ),
      descriptionBelow: true,
      icon: <FocusIcon className={ITEM_ICON_CLASS} />,
      run: async () => {
        toggleMochaFocus();
      },
    },
    {
      kind: "action",
      value: "action:skill-candidates",
      searchTerms: ["skill", "skills", "candidates", "miner", "mocha", "repeated"],
      title: resolve(msg("Show skill candidates")),
      icon: <RepeatIcon className={ITEM_ICON_CLASS} />,
      run: async () => {
        openSkillCandidates();
      },
    },
    ...hubActions,
  ];
}
