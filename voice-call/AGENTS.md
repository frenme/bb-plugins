# Voice call

Talk to a thread's agent by voice. Everything runs on this Mac: Parakeet recognizes speech, macOS voices or downloaded neural voices (Piper) speak replies. Both run on sherpa-onnx, which the plugin downloads on first use into its own files folder.

## Layout

- `server.ts`: settings, RPC handlers (`transcribe`, `speak`, `prepare`, `prepareRecognizer`, `send`), and the `thread.idle` event that publishes each reply.
- `app.tsx`: the call button by the microphone and the call bar above the composer, in threads and on the new-thread screen. There the first phrase is sent through the composer, and the call moves into the thread it creates (`thread.created` event).
- `src/contract.ts`: RPC contract shared by the server and the page.
- `src/call.ts`: the call engine in the page: microphone, hold key, echo guard, chunked playback.
- `src/detector.ts`: where speech starts and ends, and when it may interrupt a reply.
- `src/early-transcript.ts`: a transcript started 250 ms into a pause, used only if no speech followed. Parakeet is an offline model, so this stands in for streaming.
- `src/ui/`: call bar, menu, waveform, icons.
- `src/preferences.ts`: settings kept in localStorage.
- `src/language.ts`, `src/voice-choice.ts`, `src/macos-speech.ts`, `src/neural.ts`, `src/voices.ts`: language detection and speech synthesis (server only).
- `src/recognizer.ts`: Parakeet behind sherpa-onnx's WebSocket server, one process, stopped when idle. Its wire format is in `src/recognizer-protocol.ts`.
- `src/downloads.ts`: checked downloads of the sherpa-onnx runtime, the Parakeet model and voices.
- `components/ui/`, `lib/`: vendored from bb's registry, do not edit by hand.

## Rules

- Tests cover the pure modules (text, phrases, detector, early transcript, recognizer protocol, voice choice, downloads): `npm run check`. Tests import with `.ts` extensions, so keep tested modules free of extensionless relative imports.
- CI runs `npm run check` on every pull request that touches `voice-call/`.
- Add a line to `CHANGELOG.md` and bump `version` for each release; the release tag is `voice-call/vX.Y.Z`.
- Pinned downloads carry a sha256: the runtime in `src/downloads.ts`, the model in `src/recognizer.ts`, voices in `src/voices.ts`. Update the pin with the version.
- Run `npx tsc` and `bb plugin build .` before a commit.
