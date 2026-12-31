import { useAtomValue } from "@effect/atom-react";
import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import { threadKey } from "@t3tools/client-runtime/state/entities";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { useEffect } from "react";
import { useShallow } from "zustand/react/shallow";

import { RightPanelTerminalReconciler } from "../components/PersistentThreadTerminals";
import { useComposerDraftStore } from "../composerDraftStore";
import { useRightPanelSheetLayout } from "../hooks/useRightPanelSheetLayout";
import { useThreadGone } from "../hooks/useThreadGone";
import { lazyPanel } from "../lib/lazyPanel";
import {
  clearFloatingSelections,
  type RightPanelSurface,
  selectActiveRightPanelSurface,
  selectThreadRightPanelState,
  useRightPanelStore,
} from "../rightPanelStore";
import { environmentThreadShells } from "../state/threads";
import { useThreadPopoutStore } from "../threadPopoutStore";
import type { FloatingTabView } from "./FloatingPaneWindow";
import { floatingTabKey } from "./floatingPane.logic";
import {
  keepFloatingPaneTabs,
  trackWorkingFloatingPane,
  useFloatingPaneStore,
} from "./floatingPaneStore";
import { useShownThreadRef } from "./useShownThreadRef";

// The windows can hold a whole chat, which the app's first load must not wait for.
const FloatingPaneWindow = lazyPanel(() => import("./FloatingPaneWindow"));

/** Under the mini player (47) and dialogs (50). Each window takes two: its frame, then its page. */
const BASE_Z_INDEX = 41;

/** Mocha's floating windows, over whichever thread or page is open. Mounted once at the root. */
export function MochaFloatingPanes() {
  const empty = useFloatingPaneStore((state) => state.panes.length === 0);
  return empty ? null : <FloatingPaneLayer />;
}

/** The thread key a tab's own content shows as a chat, or null for any other tab. */
const chatKeyOf = (hostRef: ScopedThreadRef, surface: RightPanelSurface | null | undefined) =>
  surface?.kind === "thread"
    ? scopedThreadKey(scopeThreadRef(hostRef.environmentId, surface.threadId))
    : null;

function FloatingPaneLayer() {
  const panes = useFloatingPaneStore((state) => state.panes);
  const narrow = useRightPanelSheetLayout();
  const popoutKeys = useThreadPopoutStore(
    useShallow((state) => state.popouts.map((popout) => popout.key)),
  );
  const allTabs = panes.flatMap((pane) => pane.tabs);
  const surfaces = useRightPanelStore(
    useShallow((state) =>
      allTabs.map((tab) =>
        selectThreadRightPanelState(state.byThreadKey, tab.hostRef).surfaces.find(
          (surface) => surface.id === tab.surfaceId,
        ),
      ),
    ),
  );
  const shownRef = useShownThreadRef();
  const filteredKeys = useAtomValue(environmentThreadShells.hiddenThreadKeysAtom);
  const shownPanelSurface = useRightPanelStore((state) =>
    selectActiveRightPanelSurface(state.byThreadKey, shownRef),
  );

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- listens for which window the user works in, which its shortcuts and new tabs follow
  useEffect(() => trackWorkingFloatingPane(), []);
  const popoutKey = popoutKeys.join("\n");
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- once tabs can float again, their panels let go of the ones they had selected meanwhile
  useEffect(() => {
    if (!narrow) clearFloatingSelections();
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- closing a pop-out lets that thread's tabs float again
  }, [narrow, popoutKey]);

  const hosts = new Map(allTabs.map(({ hostRef }) => [scopedThreadKey(hostRef), hostRef]));
  const views = new Map<string, FloatingTabView>();
  // Kept, but not drawn, while the tag filter hides their thread.
  const filteredViews = new Set<string>();
  allTabs.forEach((tab, index) => {
    const surface = surfaces[index];
    if (!surface || popoutKeys.includes(scopedThreadKey(tab.hostRef))) return;
    const key = floatingTabKey(tab);
    views.set(key, { ...tab, surface });
    const chat = surface.kind === "thread" ? surface.threadId : tab.hostRef.threadId;
    if (
      filteredKeys.has(threadKey(tab.hostRef)) ||
      filteredKeys.has(threadKey({ ...tab.hostRef, threadId: chat }))
    ) {
      filteredViews.add(key);
    }
  });
  const shownChats = new Set<string | null>();
  if (shownRef !== null) {
    shownChats.add(scopedThreadKey(shownRef));
    shownChats.add(chatKeyOf(shownRef, shownPanelSurface));
  }
  const windows = panes
    .map((pane, index) => ({ pane, zIndex: BASE_Z_INDEX + index * 2 }))
    // Drawn in a fixed order: raising a window must not move its element, which would reset it.
    .toSorted((left, right) => (left.pane.id < right.pane.id ? -1 : 1))
    .flatMap(({ pane, zIndex }) => {
      const [first, ...rest] = pane.tabs.flatMap((tab) => {
        const key = floatingTabKey(tab);
        return filteredViews.has(key) ? [] : (views.get(key) ?? []);
      });
      if (!first) return [];
      const active = rest.find((tab) => floatingTabKey(tab) === pane.activeTab) ?? first;
      const chat = pane.minimized ? null : chatKeyOf(active.hostRef, active.surface);
      const shownElsewhere = chat !== null && shownChats.has(chat);
      shownChats.add(chat);
      return [{ pane, zIndex, shownElsewhere, tabs: [first, ...rest] as const }];
    });

  return (
    <>
      {[...hosts].map(([key, hostRef]) => (
        <HostWatch key={key} hostRef={hostRef} />
      ))}
      {[...views.values()].map((tab) =>
        tab.surface.kind === "thread" ? (
          <ThreadTabWatch
            key={floatingTabKey(tab)}
            hostRef={tab.hostRef}
            surfaceId={tab.surfaceId}
            threadId={tab.surface.threadId}
          />
        ) : null,
      )}
      {narrow
        ? null
        : windows.map(({ pane, ...window }) => (
            <FloatingPaneWindow
              key={pane.id}
              pane={pane}
              tabs={window.tabs}
              zIndex={window.zIndex}
              shownRef={shownRef}
              shownElsewhere={window.shownElsewhere}
            />
          ))}
    </>
  );
}

/** Closes a thread's floating tabs once it is archived or deleted, and its ended terminals. */
function HostWatch({ hostRef }: { readonly hostRef: ScopedThreadRef }) {
  const isDraft = useComposerDraftStore((store) => store.getDraftThreadByRef(hostRef) !== null);
  const gone = useThreadGone(hostRef, isDraft) === "missing";
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- drops saved windows' tabs when the server no longer lists their thread
  useEffect(() => {
    if (!gone) return;
    const hostKey = scopedThreadKey(hostRef);
    keepFloatingPaneTabs((tab) => scopedThreadKey(tab.hostRef) !== hostKey);
  }, [gone, hostRef]);
  return <RightPanelTerminalReconciler threadRef={hostRef} />;
}

/** Closes a tab whose own thread is archived or deleted. */
function ThreadTabWatch(props: {
  readonly hostRef: ScopedThreadRef;
  readonly surfaceId: string;
  readonly threadId: ScopedThreadRef["threadId"];
}) {
  const { hostRef, surfaceId, threadId } = props;
  const gone = useThreadGone(scopeThreadRef(hostRef.environmentId, threadId)) === "missing";
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- closes the tab when the server no longer lists its thread
  useEffect(() => {
    if (gone) useRightPanelStore.getState().closeSurface(hostRef, surfaceId);
  }, [gone, hostRef, surfaceId]);
  return null;
}
