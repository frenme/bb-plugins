---
name: voice-call
description: How the Voice call plugin works, its settings, downloads and limits. Use when a user asks about talking to a thread by voice, reply speech, or Voice call problems.
---

# Voice call

Voice call lets the user talk to a thread's agent. The wave button next to the composer's microphone starts a call in a thread or on the new-thread screen. Speech is recognized on this Mac, sent to the thread, and the reply is read aloud.

## What runs where

- Recognition: Parakeet Ultra (25 European languages) on the Neural Engine through the `voice-call-asr` helper, on Apple silicon with macOS 14+. Elsewhere, or when the `recognizer` setting says `v3`, Parakeet v3 on the CPU through sherpa-onnx. It starts on the first call, stops after 10 idle minutes, and starts recognizing 250 ms into a pause.
- Speech: a macOS voice when the language has one, otherwise a Piper neural voice. Enhanced and Premium macOS voices are preferred when installed.
- Downloads go to `<bb data dir>/plugins/voice-call/files`: with Ultra the helper (2 MB) and the model (632 MB); with v3 the sherpa-onnx runtime (43 MB) and the model (465 MB). Neural voices (20–35 MB each, plus the runtime) only for languages with no macOS voice. Each file is checked against a pinned sha256. Audio never leaves the machine.

## Settings

Server settings (`bb plugin config voice-call`):

- `recognizer`: `auto` (default), `ultra` or `v3`.
- `engine`: speech voices, `auto` (default), `macos` or `neural`.
- `voice`: the macOS voice for English and unknown languages; empty picks one.
- `voices`: per-language macOS voices as JSON, for example `{"ru": "Milena"}`.

Per-browser settings live in the call bar's menu: read replies aloud, speech language, interrupting (off, normal, sensitive), send when pausing or hold Right Option, and the pause before sending (0.5–5 s).

## Troubleshooting

- "Downloading…" or "Getting ready…" stays: the first call fetches about 630 MB, and the first Ultra start compiles the model for the Neural Engine, up to a minute. Check the network and `bb plugin logs voice-call`.
- Ultra fails to start: set `recognizer` to `v3`.
- Replies stop by themselves: speakers feed the voice back into the microphone. Use headphones or set interrupting to off.
- No voice for Estonian or Maltese: macOS and Piper ship none; English is used.
- macOS only.
