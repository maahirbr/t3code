import { useAtomValue } from "@effect/atom-react";
import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { resolveTerminalSessionLabel } from "@t3tools/shared/terminalLabelsCopy";
import { useNavigate } from "@tanstack/react-router";
import { T, useGT, useMessages } from "gt-react";
import { MinusIcon, PanelRightIcon, XIcon } from "lucide-react";
import { type PointerEvent as ReactPointerEvent, useLayoutEffect, useRef } from "react";

import type { BrowserViewportResizeDirection } from "../browser/browserViewportLayout";
import {
  NO_THREAD_SHELL,
  previewFaviconOf,
  selectSideChatTabTitle,
  SurfaceIcon,
  isAttachmentSurface,
  surfaceTitle,
} from "../components/RightPanelTabs";
import { dispatchPreviewAction } from "../components/preview/previewActionBus";
import {
  preventThumbButtonFocus,
  takeThumbButtonNavigation,
} from "../components/preview/thumbButtons";
import { Button } from "../components/ui/button";
import { Empty, EmptyHeader, EmptyTitle } from "../components/ui/empty";
import { PanelTabCloseButton } from "../components/ui/panel-tab-close-button";
import { SharedTooltipTrigger } from "../components/ui/shared-tooltip";
import { toastManager } from "../components/ui/toast";
import { useDelayedStatus } from "../hooks/useDelayedStatus";
import { useRightPanelSurfaceClose } from "../hooks/useRightPanelSurfaceClose";
import { useStableCallback } from "../hooks/useStableCallback";
import { useTheme } from "../hooks/useTheme";
import { useViewportSize } from "../hooks/useViewportSize";
import { cn } from "../lib/utils";
import { workspaceAreaProps } from "../lib/workspaceFocus";
import { useThreadPreviewState } from "../previewStateStore";
import type { RightPanelSurface } from "../rightPanelStore";
import { useQuietThreadShellSelector } from "../state/entities";
import { useEnvironmentConnected, useEnvironmentLabel } from "../state/environments";
import { useKnownTerminalSessions } from "../state/terminalSessions";
import { environmentThreadShells } from "../state/threads";
import { textDirection } from "../textDirection";
import { buildThreadRouteParams } from "../threadRoutes";
import {
  clampFloatingFrame,
  clampFloatingPill,
  type FloatingFrame,
  type FloatingPane,
  type FloatingTab,
  floatingTabKey,
  resizeFloatingFrame,
} from "./floatingPane.logic";
import {
  dockFloatingTab,
  floatingPaneArea,
  focusFloatingTab,
  minimizePane,
} from "./floatingPaneActions";
import { announcePaneMoved, followPaneGesture } from "./floatingPaneGesture";
import { startTabDrag, trackPaneDrop } from "./floatingTabDrag";
import { usePaneCloseShortcut } from "./floatingPaneShortcuts";
import { placeFloatingPane } from "./floatingPaneStore";
import { FloatingSurfaceHost } from "./FloatingSurfaceHost";

/** A tab with the surface its thread's panel holds for it. */
export interface FloatingTabView extends FloatingTab {
  readonly surface: RightPanelSurface;
}

// Outside the edges: a desktop page covers whatever is inside.
const RESIZE_HANDLES: ReadonlyArray<{
  readonly direction: BrowserViewportResizeDirection;
  readonly className: string;
}> = [
  { direction: "north", className: "inset-x-0 -top-1.5 h-2 cursor-ns-resize" },
  { direction: "south", className: "inset-x-0 -bottom-1.5 h-2 cursor-ns-resize" },
  { direction: "west", className: "inset-y-0 -left-1.5 w-2 cursor-ew-resize" },
  { direction: "east", className: "inset-y-0 -right-1.5 w-2 cursor-ew-resize" },
  { direction: "northwest", className: "-top-2 -left-2 size-4 cursor-nwse-resize" },
  { direction: "northeast", className: "-top-2 -right-2 size-4 cursor-nesw-resize" },
  { direction: "southwest", className: "-bottom-2 -left-2 size-4 cursor-nesw-resize" },
  { direction: "southeast", className: "-right-2 -bottom-2 size-4 cursor-nwse-resize" },
];

function useTerminalLabels(hostRef: ScopedThreadRef): ReadonlyMap<string, string> {
  const messages = useMessages();
  const sessions = useKnownTerminalSessions(hostRef);
  return new Map(
    (sessions ?? []).map(({ target, state }) => [
      target.terminalId,
      resolveTerminalSessionLabel(target.terminalId, state.summary, messages),
    ]),
  );
}

function useTabTitle({ hostRef, surface }: FloatingTabView): string {
  const messages = useMessages();
  const { sessions } = useThreadPreviewState(hostRef);
  const terminalLabels = useTerminalLabels(hostRef);
  const threadTitle = useAtomValue(
    surface.kind === "thread"
      ? environmentThreadShells.quietThreadShellAtom(
          scopeThreadRef(hostRef.environmentId, surface.threadId),
        )
      : NO_THREAD_SHELL,
    selectSideChatTabTitle,
  );
  return threadTitle ?? surfaceTitle(surface, sessions, terminalLabels, messages);
}

function TabIcon({ hostRef, surface }: FloatingTabView) {
  const { sessions, desktopByTabId } = useThreadPreviewState(hostRef);
  const { resolvedTheme } = useTheme();
  const favicon = previewFaviconOf(surface, sessions, desktopByTabId);
  return (
    <SurfaceIcon
      surface={surface}
      previewUrl={favicon.url}
      previewCapturedUrl={favicon.capturedUrl}
      theme={resolvedTheme}
      environmentId={hostRef.environmentId}
      pullRequestStatusSeed={undefined}
    />
  );
}

function FloatingTabChip({
  tab,
  active,
}: {
  readonly tab: FloatingTabView;
  readonly active: boolean;
}) {
  const gt = useGT();
  const { hostRef, surface } = tab;
  const title = useTabTitle(tab);
  const threadTitle = useQuietThreadShellSelector(hostRef, (shell) => shell?.title ?? null);
  const { closeSurface } = useRightPanelSurfaceClose({
    threadRef: hostRef,
    terminalLabelsById: useTerminalLabels(hostRef),
  });
  return (
    <div
      className={cn(
        "group/tab relative isolate flex h-6 max-w-44 min-w-0 items-center gap-0.5 rounded-md pr-2 pl-1.5 text-xs",
        active
          ? "bg-accent text-foreground"
          : "text-muted-foreground hover:bg-accent/60 hover:text-foreground",
      )}
      data-floating-tab={floatingTabKey(tab)}
      onAuxClick={(event) => {
        if (event.button === 1) closeSurface(surface);
      }}
    >
      <PanelTabCloseButton label={gt`Close ${{ title }}`} onClick={() => closeSurface(surface)}>
        <TabIcon {...tab} />
      </PanelTabCloseButton>
      <SharedTooltipTrigger
        render={
          <button
            type="button"
            aria-pressed={active}
            className="flex min-w-0 cursor-pointer items-center before:absolute before:inset-0 before:-z-10 before:rounded-md"
            onClick={() => focusFloatingTab(tab)}
          >
            <span
              className="truncate"
              dir={textDirection(title)}
              data-mocha-sensitive={isAttachmentSurface(surface) ? "" : undefined}
            >
              {title}
            </span>
          </button>
        }
        // Windows hold tabs of any thread, so the tab's own name does not say whose it is.
        label={
          <>
            <bdi
              dir={textDirection(title)}
              data-mocha-sensitive={isAttachmentSurface(surface) ? "" : undefined}
            >
              {title}
            </bdi>
            {threadTitle === null || threadTitle === title ? null : (
              <>
                {" · "}
                <bdi dir={textDirection(threadTitle)}>{threadTitle}</bdi>
              </>
            )}
          </>
        }
      />
    </div>
  );
}

function OfflineNotice({ hostRef }: { readonly hostRef: ScopedThreadRef }) {
  const gt = useGT();
  const connected = useEnvironmentConnected(hostRef.environmentId);
  const machine = useEnvironmentLabel(hostRef.environmentId) ?? gt`This machine`;
  // A short reconnect is not worth a line that comes and goes.
  const offline = useDelayedStatus(hostRef.environmentId, connected ? null : true, 2000);
  if (offline === null) return null;
  return (
    <p
      role="status"
      className="shrink-0 border-b border-border/60 px-3 py-1.5 text-xs text-muted-foreground"
    >
      {gt`${{ machine }} is disconnected. This window catches up when it is back.`}
    </p>
  );
}

function WindowButton(props: {
  readonly label: string;
  readonly onClick: () => void;
  readonly children: React.ReactNode;
}) {
  return (
    <SharedTooltipTrigger
      render={
        <Button
          variant="ghost-muted"
          size="icon-xs"
          aria-label={props.label}
          onClick={props.onClick}
        />
      }
      label={props.label}
      side="bottom"
    >
      {props.children}
    </SharedTooltipTrigger>
  );
}

interface FloatingPaneWindowProps {
  readonly pane: FloatingPane;
  readonly tabs: readonly [FloatingTabView, ...FloatingTabView[]];
  readonly zIndex: number;
  /** The thread in the main view, whose panel is on screen. */
  readonly shownRef: ScopedThreadRef | null;
  /** The selected tab is a thread that shows elsewhere too; one chat cannot be drawn twice. */
  readonly shownElsewhere: boolean;
}

export default function FloatingPaneWindow(props: FloatingPaneWindowProps) {
  const active =
    props.tabs.find((tab) => floatingTabKey(tab) === props.pane.activeTab) ?? props.tabs[0];
  return props.pane.minimized ? (
    <Pill {...props} active={active} />
  ) : (
    <OpenWindow {...props} active={active} />
  );
}

function Pill({
  pane,
  tabs,
  active,
  zIndex,
}: FloatingPaneWindowProps & { readonly active: FloatingTabView }) {
  const gt = useGT();
  const title = useTabTitle(active);
  const viewport = useViewportSize();
  const elementRef = useRef<HTMLDivElement | null>(null);
  const place = clampFloatingPill(pane, viewport);
  const startDrag = (event: ReactPointerEvent<HTMLElement>) =>
    followPaneGesture(event, {
      frameAt: (delta) =>
        clampFloatingPill({ ...pane, x: place.x + delta.x, y: place.y + delta.y }, viewport),
      onFrame: (next) => drawMove(elementRef.current, place, next),
      onEnd: (next) => {
        settle(elementRef.current, next);
        placeFloatingPane(pane.id, next);
      },
      onCancel: () => settle(elementRef.current, place),
    });
  return (
    <div
      ref={elementRef}
      className="fixed touch-none [-webkit-app-region:no-drag]"
      style={{ left: place.x, top: place.y, zIndex }}
      data-floating-pill={pane.id}
      onPointerDown={startDrag}
    >
      <Button
        variant="outline"
        size="xs"
        className="max-w-56"
        aria-label={gt`Restore ${{ title }}`}
        onClick={() => focusFloatingTab(active)}
      >
        <span className="relative flex shrink-0">
          <TabIcon {...active} />
        </span>
        <span
          className="truncate"
          dir={textDirection(title)}
          data-mocha-sensitive={isAttachmentSurface(active.surface) ? "" : undefined}
        >
          {title}
        </span>
        {tabs.length > 1 ? (
          <span className="shrink-0 text-muted-foreground tabular-nums">+{tabs.length - 1}</span>
        ) : null}
      </Button>
    </div>
  );
}

const drawMove = (
  element: HTMLElement | null,
  start: Pick<FloatingFrame, "x" | "y">,
  next: FloatingFrame,
) => {
  if (!element) return;
  element.style.transform = `translate3d(${next.x - start.x}px, ${next.y - start.y}px, 0)`;
  announcePaneMoved(element);
};

/** Swaps a drag's transform for the real position in one step, before React draws the saved one. */
const settle = (element: HTMLElement | null, { x, y }: Pick<FloatingFrame, "x" | "y">) => {
  if (!element) return;
  element.style.transform = "";
  element.style.left = `${x}px`;
  element.style.top = `${y}px`;
  announcePaneMoved(element);
};

function OpenWindow({
  pane,
  tabs,
  active,
  zIndex,
  shownRef,
  shownElsewhere,
}: FloatingPaneWindowProps & { readonly active: FloatingTabView }) {
  const gt = useGT();
  const messages = useMessages();
  const navigate = useNavigate();
  const title = useTabTitle(active);
  const { hostRef, surface } = active;
  const hostTitle = useQuietThreadShellSelector(hostRef, (shell) => shell?.title ?? null);
  const terminalLabelsById = useTerminalLabels(hostRef);
  const { closeSurface } = useRightPanelSurfaceClose({ threadRef: hostRef, terminalLabelsById });
  usePaneCloseShortcut(pane.id, () => closeSurface(surface));
  const viewport = useViewportSize();
  const elementRef = useRef<HTMLElement | null>(null);
  const frame = clampFloatingFrame(pane, viewport);
  const hostKey = scopedThreadKey(hostRef);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- a desktop page is drawn outside the window, so it re-reads its slot once the window is laid out
  useLayoutEffect(() => {
    if (elementRef.current) announcePaneMoved(elementRef.current);
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- each of these moves the slot, which only a size change reports by itself
  }, [frame.x, frame.y, frame.width, frame.height, zIndex]);

  const readShownRef = useStableCallback(() => shownRef);
  const startDrag = (event: ReactPointerEvent<HTMLElement>) => {
    if (event.button !== 0 || !(event.target instanceof Element)) return;
    const chip = event.target.closest<HTMLElement>("[data-floating-tab]");
    const held = tabs.find((tab) => floatingTabKey(tab) === chip?.dataset.floatingTab);
    // A window's only tab moves the window.
    if (chip && held && pane.tabs.length > 1) {
      const { hostRef, surfaceId } = held;
      startTabDrag(event.nativeEvent, {
        tab: { hostRef, surfaceId },
        source: chip,
        from: { paneId: pane.id, readShownRef },
        messages,
      });
      return;
    }
    const target = trackPaneDrop(event.nativeEvent, pane.id, readShownRef, held !== undefined);
    followPaneGesture(event, {
      frameAt: (delta) =>
        clampFloatingFrame({ ...frame, x: frame.x + delta.x, y: frame.y + delta.y }, viewport),
      onFrame: (next, point) => {
        drawMove(elementRef.current, frame, next);
        target.show(point);
      },
      onEnd: (next, point) => {
        if (point && target.drop(point, messages)) return;
        target.close();
        settle(elementRef.current, next);
        placeFloatingPane(pane.id, next);
      },
      onCancel: () => {
        target.close();
        settle(elementRef.current, frame);
      },
    });
  };
  const startResize = (
    event: ReactPointerEvent<HTMLElement>,
    direction: BrowserViewportResizeDirection,
  ) => {
    const draw = (next: FloatingFrame) => {
      const element = elementRef.current;
      if (!element) return;
      element.style.width = `${next.width}px`;
      element.style.height = `${next.height}px`;
      settle(element, next);
    };
    followPaneGesture(event, {
      frameAt: (delta) => resizeFloatingFrame(frame, direction, delta, viewport),
      onFrame: draw,
      onEnd: (next) => {
        draw(next);
        placeFloatingPane(pane.id, next);
      },
      onCancel: () => draw(frame),
    });
  };

  const dock = () => {
    dockFloatingTab(active, shownRef, messages);
    if (shownRef !== null && scopedThreadKey(shownRef) === hostKey) return;
    toastManager.add({
      type: "success",
      title: hostTitle
        ? gt`Back in the panel of “${{ thread: hostTitle }}”`
        : gt`Back in its thread's panel`,
      actionProps: {
        children: gt`Open thread`,
        onClick: () =>
          void navigate({
            to: "/$environmentId/$threadId",
            params: buildThreadRouteParams(hostRef),
          }),
      },
    });
  };

  return (
    <section
      ref={elementRef}
      {...workspaceAreaProps(floatingPaneArea(pane.id), 6, title)}
      data-workspace-focus-key={floatingTabKey(active)}
      data-floating-pane={pane.id}
      data-preview-panel-mode="floating"
      className="fixed rounded-lg bg-background text-foreground shadow-2xl/35 ring-1 ring-border outline-none [-webkit-app-region:no-drag]"
      style={{
        left: frame.x,
        top: frame.y,
        width: frame.width,
        height: frame.height,
        zIndex,
      }}
      onMouseDown={preventThumbButtonFocus}
      onMouseUp={(event) =>
        takeThumbButtonNavigation(
          event,
          surface.kind === "preview" ? (action) => dispatchPreviewAction(action) : undefined,
        )
      }
    >
      <div className="absolute inset-0 flex flex-col overflow-hidden rounded-[inherit]">
        <div
          className="flex h-9 shrink-0 cursor-default touch-none items-center gap-1 border-b border-border/60 px-1.5 select-none"
          onPointerDown={startDrag}
          onMouseDown={(event) => {
            // Moving a window must not take the cursor out of it.
            if (elementRef.current?.contains(document.activeElement)) event.preventDefault();
          }}
        >
          <div className="flex min-w-0 flex-1 items-center gap-1">
            {tabs.map((tab) => (
              <FloatingTabChip key={floatingTabKey(tab)} tab={tab} active={tab === active} />
            ))}
          </div>
          <WindowButton label={gt`Move back to the panel`} onClick={dock}>
            <PanelRightIcon />
          </WindowButton>
          <WindowButton label={gt`Minimize`} onClick={() => minimizePane(pane.id)}>
            <MinusIcon />
          </WindowButton>
          <WindowButton label={gt`Close tab`} onClick={() => closeSurface(surface)}>
            <XIcon />
          </WindowButton>
        </div>
        <OfflineNotice hostRef={hostRef} />
        <div className="relative flex min-h-0 flex-1 flex-col" data-right-panel-surface-content>
          {shownElsewhere ? (
            <Empty>
              <EmptyHeader>
                <EmptyTitle>
                  <T>This thread is already on screen</T>
                </EmptyTitle>
              </EmptyHeader>
            </Empty>
          ) : (
            <FloatingSurfaceHost
              key={hostKey}
              paneId={pane.id}
              hostRef={hostRef}
              surface={surface}
              surfaces={tabs.flatMap((tab) =>
                scopedThreadKey(tab.hostRef) === hostKey ? [tab.surface] : [],
              )}
              terminalLabelsById={terminalLabelsById}
              onClose={closeSurface}
            />
          )}
        </div>
      </div>
      {RESIZE_HANDLES.map(({ direction, className }) => (
        <div
          key={direction}
          role="presentation"
          className={cn("absolute touch-none", className)}
          onPointerDown={(event) => startResize(event, direction)}
        />
      ))}
    </section>
  );
}
