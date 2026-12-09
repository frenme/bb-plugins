import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import type { CallMode, Interrupting } from "../call";
import { LANGUAGES } from "../languages";
import { AUTO_LANGUAGE, PAUSE_SECONDS } from "../preferences";
import type { CallSettings } from "./call-settings";
import { MoreIcon } from "./icons";

const languageNames = new Intl.DisplayNames(["en"], { type: "language" });

export function CallMenu({ settings, onSilence }: { settings: CallSettings; onSilence: () => void }) {
  const { mode, language, interrupting, pause, speak } = settings;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button type="button" variant="ghost" size="icon" className="size-8 rounded-lg" aria-label="Call settings">
          <MoreIcon />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent side="top" align="end" className="max-h-80 overflow-y-auto">
        <DropdownMenuCheckboxItem
          checked={speak}
          onCheckedChange={(checked) => {
            settings.setSpeak(checked);
            if (!checked) onSilence();
          }}
        >
          Read replies aloud
        </DropdownMenuCheckboxItem>

        <DropdownMenuSeparator />
        <DropdownMenuLabel>Speech language</DropdownMenuLabel>
        <DropdownMenuRadioGroup value={language} onValueChange={settings.setLanguage}>
          <DropdownMenuRadioItem value={AUTO_LANGUAGE}>Auto-detect</DropdownMenuRadioItem>
          {LANGUAGES.map((code) => (
            <DropdownMenuRadioItem key={code} value={code}>
              {languageNames.of(code) ?? code}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>

        <DropdownMenuSeparator />
        <DropdownMenuLabel>Interrupting the reply</DropdownMenuLabel>
        <DropdownMenuRadioGroup value={interrupting} onValueChange={(value) => settings.setInterrupting(value as Interrupting)}>
          <DropdownMenuRadioItem value="off">Off</DropdownMenuRadioItem>
          <DropdownMenuRadioItem value="normal">Normal</DropdownMenuRadioItem>
          <DropdownMenuRadioItem value="sensitive">Sensitive</DropdownMenuRadioItem>
        </DropdownMenuRadioGroup>

        <DropdownMenuSeparator />
        <DropdownMenuLabel>Recording</DropdownMenuLabel>
        <DropdownMenuRadioGroup value={mode} onValueChange={(value) => settings.setMode(value as CallMode)}>
          <DropdownMenuRadioItem value="auto">Send when I pause</DropdownMenuRadioItem>
          <DropdownMenuRadioItem value="hold">Hold Right Option to talk</DropdownMenuRadioItem>
        </DropdownMenuRadioGroup>

        {mode === "auto" ? (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuLabel>Pause before sending</DropdownMenuLabel>
            <DropdownMenuRadioGroup value={String(pause)} onValueChange={(value) => settings.setPause(Number(value))}>
              {PAUSE_SECONDS.map((seconds) => (
                <DropdownMenuRadioItem key={seconds} value={String(seconds)}>
                  {seconds} s
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
          </>
        ) : null}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
