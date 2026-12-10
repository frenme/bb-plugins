import { definePluginApp, useComposer, useRealtime } from "@get-bb/plugin-sdk/app";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { NEW_THREAD, setActiveCall, threadCreated, useActiveCall } from "./src/active-call";
import { CREATED_CHANNEL } from "./src/channels";
import { CallBar } from "./src/ui/call-bar";
import { WaveIcon } from "./src/ui/icons";

function CallButton() {
  const composer = useComposer();
  const active = useActiveCall();
  const { scope } = composer;
  if (scope.kind !== "thread" && scope.kind !== "new-thread") return null;
  const target = scope.kind === "thread" ? scope.threadId : NEW_THREAD;
  const calling = active === target;
  const label = calling ? "End voice call" : "Start voice call";
  return (
    <TooltipProvider delayDuration={300}>
      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="size-8 rounded-lg"
            aria-label={label}
            aria-pressed={calling}
            onClick={() => setActiveCall(calling ? null : target)}
          >
            <WaveIcon />
          </Button>
        </TooltipTrigger>
        <TooltipContent side="top">{label}</TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}

function CallBanner() {
  const composer = useComposer();
  const active = useActiveCall();
  const { scope } = composer;
  if (scope.kind === "thread" && active === scope.threadId) {
    return <CallBar target={{ kind: "thread", threadId: scope.threadId }} />;
  }
  if (scope.kind === "new-thread" && active === NEW_THREAD) {
    return <CallBar target={{ kind: "new", composer, projectId: scope.projectId }} />;
  }
  return null;
}

// Always mounted, so a call moves into its new thread even while the screens change.
function ThreadCreatedListener() {
  useRealtime(CREATED_CHANNEL, (payload) => {
    const created = payload as { threadId?: unknown; projectId?: unknown; isRoot?: unknown };
    if (typeof created.threadId !== "string" || typeof created.projectId !== "string") return;
    threadCreated({ threadId: created.threadId, projectId: created.projectId, isRoot: created.isRoot === true });
  });
  return null;
}

export default definePluginApp((app) => {
  app.slots.experimental_appOverlay({ id: "thread-created", component: ThreadCreatedListener });
  app.composer.customize({
    id: "voice-call",
    scopes: ["thread", "new-thread"],
    actions: [{ id: "call", component: CallButton }],
    banners: [{ id: "call-bar", component: CallBanner, chrome: "bare" }],
  });
});
