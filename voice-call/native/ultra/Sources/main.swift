// Parakeet Ultra on the Neural Engine, one JSON line in and one out per request.
// Request: {"id": 1, "pcm": "<base64 16 kHz mono int16 little-endian>"}
// Reply: {"id": 1, "text": "..."} or {"id": 1, "error": "..."}; {"ready": true} once loaded.
import FluidAudio
import Foundation

let sampleRate = 16_000

func emit(_ object: [String: Any]) {
    guard var data = try? JSONSerialization.data(withJSONObject: object) else { return }
    data.append(0x0A)
    FileHandle.standardOutput.write(data)
}

func modelDirectory() -> URL? {
    let args = CommandLine.arguments
    guard let index = args.firstIndex(of: "--model"), index + 1 < args.count else { return nil }
    return URL(fileURLWithPath: args[index + 1], isDirectory: true)
}

func samples(fromBase64 base64: String) -> [Float]? {
    guard let data = Data(base64Encoded: base64), data.count % 2 == 0 else { return nil }
    return data.withUnsafeBytes { raw in
        raw.bindMemory(to: Int16.self).map { Float(Int16(littleEndian: $0)) / 32768 }
    }
}

struct Request: Decodable {
    let id: Int
    let pcm: String
}

func transcribe(_ manager: AsrManager, _ audio: [Float]) async throws -> String {
    var state = try TdtDecoderState()
    return try await manager.transcribe(audio, decoderState: &state).text
        .trimmingCharacters(in: .whitespacesAndNewlines)
}

guard let directory = modelDirectory() else {
    emit(["error": "Missing --model"])
    exit(2)
}

let manager: AsrManager
do {
    let models = try AsrModels.loadLocal(from: directory, version: .ultra)
    manager = AsrManager(config: .default, models: models)
    // The first decode compiles the graphs for the Neural Engine.
    _ = try await transcribe(manager, [Float](repeating: 0, count: sampleRate))
} catch {
    emit(["error": "Could not load Parakeet Ultra: \(error.localizedDescription)"])
    exit(2)
}
emit(["ready": true])

let decoder = JSONDecoder()
for try await line in FileHandle.standardInput.bytes.lines {
    guard let request = try? decoder.decode(Request.self, from: Data(line.utf8)) else { continue }
    guard let audio = samples(fromBase64: request.pcm), !audio.isEmpty else {
        emit(["id": request.id, "error": "Invalid audio"])
        continue
    }
    do {
        emit(["id": request.id, "text": try await transcribe(manager, audio)])
    } catch {
        emit(["id": request.id, "error": error.localizedDescription])
    }
}
