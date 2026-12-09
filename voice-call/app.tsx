import { definePluginApp, useComposer } from "@get-bb/plugin-sdk/app";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { NEW_THREAD, setActiveCall, useActiveCall } from "./src/active-call";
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

export default definePluginApp((app) => {
  app.composer.customize({
    id: "voice-call",
    scopes: ["thread", "new-thread"],
    actions: [{ id: "call", component: CallButton }],
    banners: [{ id: "call-bar", component: CallBanner, chrome: "bare" }],
  });
});
