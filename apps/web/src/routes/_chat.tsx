import { Outlet, createFileRoute, redirect } from "@tanstack/react-router";
import { useEffect } from "react";

// mocha-layer: phone-load
import {
  loadThreadRouteView,
  preloadThreadRouteView,
  useRenderThread,
} from "../components/threadRouteViewChunk";
import { GlobalVoiceInputIndicator } from "../components/chat/GlobalVoiceInputIndicator";
import {
  getAppModalReturnThreadTarget,
  isAppModalPage,
} from "../components/sidebar/mainAppLocation";
import { SidebarInset } from "../components/ui/sidebar";
import { resolveThreadRouteTarget } from "../threadRoutes";
import { retainThreadFindForRoute } from "../components/chat/threadFindStore";
import { ThreadLinkPrompt } from "../components/promptLinks/ThreadLinkPrompt";
import { useShownThreadRouteTarget } from "../hooks/useShownThreadRouteTarget";

// Lets the page that is on screen load its own data first.
const CHAT_PRELOAD_DELAY_MS = 2_000;

function ChatRouteLayout() {
  // Render both routes here so draft promotion keeps the same ChatView mounted.
  const { shownTarget, modalOpen } = useShownThreadRouteTarget();
  const renderThread = useRenderThread();
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- fetches the chat chunk after a page without a thread is up, so the first thread opens at once
  useEffect(() => {
    const timer = setTimeout(preloadThreadRouteView, CHAT_PRELOAD_DELAY_MS);
    return () => clearTimeout(timer);
  }, []);
  return (
    <>
      {shownTarget?.kind === "server" && !modalOpen ? (
        <ThreadLinkPrompt threadRef={shownTarget.threadRef} />
      ) : null}
      {shownTarget && renderThread ? (
        renderThread({ target: shownTarget, background: modalOpen })
      ) : shownTarget || modalOpen ? (
        <SidebarInset className="h-dvh" />
      ) : (
        <Outlet />
      )}
      {modalOpen ? <Outlet /> : null}
      <GlobalVoiceInputIndicator hidden={modalOpen} />
    </>
  );
}

export const Route = createFileRoute("/_chat")({
  beforeLoad: async ({ context, location, params, preload }) => {
    if (
      context.authGateState.status !== "authenticated" &&
      context.authGateState.status !== "hosted-static"
    ) {
      throw redirect({ to: "/pair", replace: true });
    }
    const appModalPage = isAppModalPage(location.pathname);
    // Settings and Usage show the thread that opened them behind the page.
    const target = appModalPage
      ? getAppModalReturnThreadTarget()
      : resolveThreadRouteTarget(params);
    if (target !== null) {
      // A link under the pointer must not reload the app when the download fails.
      if (preload) preloadThreadRouteView();
      else await loadThreadRouteView();
    }
    return { appModalPage };
  },
  component: ChatRouteLayout,
  // Every match carries the whole location's params, so this layout sees the thread route's too.
  onEnter: ({ context, params }) => retainThreadFindForRouteMatch(context.appModalPage, params),
  onStay: ({ context, params }) => retainThreadFindForRouteMatch(context.appModalPage, params),
  onLeave: () => retainThreadFindForRoute({ modalPage: false, threadRef: null }),
});

function retainThreadFindForRouteMatch(
  modalPage: boolean,
  params: Partial<Record<"environmentId" | "threadId", string>>,
) {
  const target = resolveThreadRouteTarget(params);
  retainThreadFindForRoute({
    modalPage,
    threadRef: target?.kind === "server" ? target.threadRef : null,
  });
}
