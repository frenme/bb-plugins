# voice-call-asr

Runs Parakeet Ultra on the Neural Engine for the Voice call plugin, through [FluidAudio](https://github.com/FluidInference/FluidAudio) (Apache-2.0). macOS 14+, Apple silicon.

```sh
voice-call-asr --model <folder with the Core ML model>
```

It reads one JSON request per line on stdin, `{"id": 1, "pcm": "<base64 16 kHz mono int16 little-endian>"}`, and writes `{"id": 1, "text": "..."}` or `{"id": 1, "error": "..."}` per line on stdout. It writes `{"ready": true}` once the model is loaded, and exits when stdin closes.

CI builds it on the tag `voice-call-asr/vX.Y.Z` and attaches it to that release. The plugin pins the release asset's sha256 in `src/ultra-recognizer.ts`.
