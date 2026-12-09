import { definePluginApp, useComposer } from "@get-bb/plugin-sdk/app";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { setActiveCall, useActiveCall } from "./src/active-call";
import { CallBar } from "./src/ui/call-bar";
import { WaveIcon } from "./src/ui/icons";

function CallButton() {
  const composer = useComposer();
  const active = useActiveCall();
  if (composer.scope.kind !== "thread") return null;
  const { threadId } = composer.scope;
  const calling = active === threadId;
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
            onClick={() => setActiveCall(calling ? null : threadId)}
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
  if (composer.scope.kind !== "thread" || active !== composer.scope.threadId) return null;
  return <CallBar threadId={composer.scope.threadId} />;
}

export default definePluginApp((app) => {
  app.composer.customize({
    id: "voice-call",
    scopes: ["thread"],
    actions: [{ id: "call", component: CallButton }],
    banners: [{ id: "call-bar", component: CallBanner, chrome: "bare" }],
  });
});
