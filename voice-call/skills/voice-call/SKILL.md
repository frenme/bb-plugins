---
name: voice-call
description: How the Voice call plugin works, its settings, downloads and limits. Use when a user asks about talking to a thread by voice, reply speech, or Voice call problems.
---

# Voice call

Voice call lets the user talk to a thread's agent. The wave button next to the composer's microphone starts a call in a thread or on the new-thread screen. Speech is recognized on this Mac, sent to the thread, and the reply is read aloud.

## What runs where

- Recognition: NVIDIA Parakeet TDT 0.6B v3 (25 European languages) behind sherpa-onnx's WebSocket server, started on the first call and stopped after 10 idle minutes. Recognition starts 250 ms into a pause, so the text is ready when the pause before sending ends.
- Speech: a macOS voice when the language has one, otherwise a Piper neural voice. Enhanced and Premium macOS voices are preferred when installed.
- Downloads go to `<bb data dir>/plugins/voice-call/files`: the sherpa-onnx runtime (43 MB), the Parakeet model (465 MB) and neural voices (20–35 MB each). Each is checked against a pinned sha256. Audio never leaves the machine.

## Settings

Server settings (`bb plugin config voice-call`):

- `engine`: `auto` (default), `macos` or `neural`.
- `voice`: the macOS voice for English and unknown languages; empty picks one.
- `voices`: per-language macOS voices as JSON, for example `{"ru": "Milena"}`.

Per-browser settings live in the call bar's menu: read replies aloud, speech language, interrupting (off, normal, sensitive), send when pausing or hold Right Option, and the pause before sending (0.5–5 s).

## Troubleshooting

- "Downloading…" stays: the first call fetches about 500 MB; check the network and `bb plugin logs voice-call`.
- Replies stop by themselves: speakers feed the voice back into the microphone. Use headphones or set interrupting to off.
- No voice for Estonian or Maltese: macOS and Piper ship none; English is used.
- macOS only.
