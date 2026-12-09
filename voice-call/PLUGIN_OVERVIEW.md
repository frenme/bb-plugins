Talk to a thread's agent by voice. Press the wave button next to the microphone, speak, and the agent's reply is read back to you. Everything runs on your Mac: your speech is recognized and the reply is spoken locally, so no audio leaves the machine.

## How it works

- **Start a call** from any thread, or from the new-thread screen. A phrase on the new-thread screen creates the thread with the project, model and access mode you picked, and the call carries on inside it.
- **Two ways to talk.** Send when I pause, or hold Right Option and release to send.
- **Interrupt.** Talk over a reply to cut it short. Sensitivity is adjustable, or switch it off.
- **Read replies aloud** can be turned off if you would rather read the screen and only speak your input.
- **25 languages.** Speech recognition is NVIDIA Parakeet v3 and detects the language itself. Replies are spoken in the language they are written in, with a macOS voice when there is one and a downloaded neural voice otherwise. Pick a language by hand from the menu if you prefer.

## First use

macOS only. On the first call the plugin downloads the speech engine and the recognition model, about 500 MB, into its own folder. Neural voices are fetched per language, about 20 to 35 MB each. Every download is checked against a pinned checksum and comes from the sherpa-onnx releases on GitHub. Only these downloads touch the network; your audio never does.

For better macOS voices, download Enhanced or Premium ones in System Settings under Accessibility, Spoken Content. The plugin prefers them automatically.

## Limits

- Speakers can feed the reply back into the microphone. The plugin guards against it, but headphones work best.
- Estonian, Latvian and Maltese have no macOS voice; Estonian and Maltese have no neural voice either.

## Credits

Speech recognition and synthesis run on [sherpa-onnx](https://github.com/k2-fsa/sherpa-onnx). Recognition uses [NVIDIA Parakeet TDT 0.6B v3](https://huggingface.co/nvidia/parakeet-tdt-0.6b-v3). Neural voices come from [Piper](https://github.com/rhasspy/piper); each voice has its own license.
