# Voice call

Talk to a thread's agent by voice. Everything runs on this Mac: Parakeet recognizes speech, macOS voices or downloaded neural voices (sherpa-onnx, Piper) speak replies.

## Layout

- `server.ts`: settings, RPC handlers (`transcribe`, `speak`, `prepare`, `send`), and the `thread.idle` event that publishes each reply.
- `app.tsx`: the call button by the microphone and the call bar above the composer.
- `src/contract.ts`: RPC contract shared by the server and the page.
- `src/call.ts`: the call engine in the page. Voice activity detection, hold key, interrupting, echo guard, chunked playback.
- `src/ui/`: call bar, menu, waveform, icons.
- `src/preferences.ts`: settings kept in localStorage.
- `src/language.ts`, `src/macos-speech.ts`, `src/neural.ts`, `src/voices.ts`: language detection and speech synthesis (server only).
- `src/parakeet.ts`: the long-lived Parakeet process.
- `components/ui/`, `lib/`: vendored from bb's registry, do not edit by hand.

## Rules

- Pure logic in `src/text.ts` and `src/phrases.ts` has tests: `npm test`.
- Pinned downloads in `src/neural.ts` and `src/voices.ts` carry a sha256; update both together.
- Run `npx tsc` and `bb plugin build .` before a commit.
