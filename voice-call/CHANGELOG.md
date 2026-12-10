# Changelog

## 0.4.1

- Fixed: ending a call while it was still opening the microphone left the microphone on.
- Fixed: a call started on the new-thread screen could end instead of moving into its thread when the thread appeared after the screen changed.
- Fixed: one failed request left its error in place of the waveform for the rest of the call; such errors now clear after a few seconds.
- Fixed: a tap of Right Option shorter than 300 ms showed an error; it is now ignored.
- Fixed: Right Option held while the window lost focus kept recording.
- Fixed: a reply started playing while you were talking; it now waits until you finish.
- Fixed: an empty recognition result left the call in the thinking state.
- Fixed: switching the recognizer while Parakeet v3 was starting left its process running.
- Fixed: a download that stopped sending data hung forever; it now gives up after a minute.
- Fixed: list items were read as one run-on sentence, and a reply chunk starting with a dash broke neural voices.
- The waveform follows the width of the window.
- The page bundle no longer includes the RPC schemas: 52 KB instead of 246 KB.

## 0.4.0

- Speech recognition runs Parakeet Ultra on the Neural Engine on Apple silicon with macOS 14+: about 50 ms per phrase instead of 200 to 700 ms, about 130 MB of memory instead of 640 MB, and fewer errors (FLEURS word error rate 11.7 % instead of 14.8 %, as measured by FluidInference). Other Macs keep Parakeet v3; the `recognizer` setting picks one by hand.
- The Ultra helper, `voice-call-asr`, is built by CI from `native/ultra` and downloaded with a pinned checksum; the model comes from a pinned Hugging Face revision, each file checked.
- Models the chosen recognizer does not use are deleted.
- A neural voice is fetched only for a language with no macOS voice.
- Fixed: a download could write a truncated file while its checksum passed.

## 0.3.0

- Early transcription: a quarter second into a pause, the words so far are already being recognized, so the text is usually ready when the pause ends. More speech after that discards the early result.
- MIT license.

## 0.2.0

- Parakeet is unloaded after 10 minutes without a call, freeing about 640 MB of memory.
- Regional macOS voices with long names, like "Eddy (German (Germany))", are now found.
- Speech detection, the recognizer protocol, voice choice and checked downloads are covered by tests, which run in CI.
- A skill describes the plugin to agents.

## 0.1.0

- First release: voice calls in threads and on the new-thread screen, local Parakeet recognition, macOS and neural voices, interrupting, echo guard, and a call menu.
