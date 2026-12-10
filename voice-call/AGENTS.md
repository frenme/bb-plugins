# Voice call

Talk to a thread's agent by voice. Everything runs on this Mac. Parakeet Ultra recognizes speech on the Neural Engine (Parakeet v3 on sherpa-onnx where Ultra cannot run); macOS voices or downloaded Piper voices speak replies. Every download goes into the plugin's own files folder with a pinned checksum.

## Layout

- `server.ts`: settings, RPC handlers (`transcribe`, `speak`, `prepare`, `prepareRecognizer`, `send`), and the `thread.idle` event that publishes each reply.
- `app.tsx`: the call button by the microphone and the call bar above the composer, in threads and on the new-thread screen. There the first phrase is sent through the composer, and the call moves into the thread it creates (`thread.created` event).
- `src/contract.ts`: RPC contract. The page imports only its type; realtime channel names are in `src/channels.ts`.
- `src/active-call.ts`: which thread has the call, and moving a call from the new-thread screen into the thread it creates (listened for in `app.tsx`, always mounted).
- `src/call.ts`: the call engine in the page: microphone, hold key, echo guard, chunked playback.
- `src/detector.ts`: where speech starts and ends, and when it may interrupt a reply.
- `src/early-transcript.ts`: a transcript started 250 ms into a pause, used only if no speech followed. Parakeet is an offline model, so this stands in for streaming.
- `src/ui/`: call bar, menu, waveform, icons.
- `src/preferences.ts`: settings kept in localStorage.
- `src/language.ts`, `src/voice-choice.ts`, `src/macos-speech.ts`, `src/neural.ts`, `src/voices.ts`: language detection and speech synthesis (server only).
- `src/recognizer.ts`: the recognizer interface and the auto choice. `src/ultra-recognizer.ts` runs the `voice-call-asr` helper through `src/json-line-process.ts`; its model files are pinned in `src/ultra-model.ts`. `src/sherpa-recognizer.ts` runs Parakeet v3 behind sherpa-onnx's WebSocket server, wire format in `src/recognizer-protocol.ts`. Either stops after 10 idle minutes.
- `native/ultra/`: the Swift helper on FluidAudio. CI builds it on the tag `voice-call-asr/vX.Y.Z` and attaches it to that release; bump `HELPER_VERSION` and `HELPER_SHA256` in `src/ultra-recognizer.ts` to use a new build.
- `src/cleanup.ts`: deletes models and helpers the chosen recognizer does not use.
- `src/downloads.ts`: checked downloads of archives and file sets, filled in a scratch folder and moved into place.
- `components/ui/`, `lib/`: vendored from bb's registry, do not edit by hand.

## Rules

- Tests cover the pure modules (text, phrases, detector, early transcript, recognizer choice and protocol, helper process, voice choice, downloads, cleanup): `npm run check`. Tests run on Node's type stripping, so tested modules have no extensionless relative imports, and `erasableSyntaxOnly` forbids syntax it cannot strip.
- CI runs `npm run check` on every pull request that touches `voice-call/`.
- Add a line to `CHANGELOG.md` and bump `version` for each release; the release tag is `voice-call/vX.Y.Z`.
- Pinned downloads carry a sha256: the sherpa runtime in `src/downloads.ts`, the v3 model in `src/sherpa-recognizer.ts`, the helper in `src/ultra-recognizer.ts`, Ultra files in `src/ultra-model.ts`, voices in `src/voices.ts`.
- Run `npx tsc` and `bb plugin build .` before a commit.
