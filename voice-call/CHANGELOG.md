# Changelog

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
