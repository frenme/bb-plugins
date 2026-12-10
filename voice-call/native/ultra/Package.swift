// swift-tools-version: 6.2
import PackageDescription

let package = Package(
    name: "VoiceCallASR",
    platforms: [.macOS(.v14)],
    dependencies: [
        // ASR only: no TTS, diarizer or text normalization.
        .package(url: "https://github.com/FluidInference/FluidAudio.git", exact: "0.18.6", traits: [])
    ],
    targets: [
        .executableTarget(
            name: "voice-call-asr",
            dependencies: [.product(name: "FluidAudio", package: "FluidAudio")],
            path: "Sources"
        )
    ]
)
