// Build with scripts/build-avframes.sh.
// Decode a local test master, find the actual sample covering an IN point, inspect PCM offline.
import AVFoundation
import CryptoKit
import ImageIO
import VideoToolbox
import UniformTypeIdentifiers
import CoreVideo
import Foundation

struct ProbeError: LocalizedError {
    let message: String
    init(_ message: String) { self.message = message }
    var errorDescription: String? { message }
}

func probe(_ asset: AVAsset, at target: CMTime) async throws -> [String: Any] {
    guard let track = try await asset.loadTracks(withMediaType: .video).first else {
        throw ProbeError("Piste vidéo absente.")
    }
    let duration = try await asset.load(.duration)
    guard target >= .zero && target < duration else { throw ProbeError("Point IN hors du média.") }
    let reader = try AVAssetReader(asset: asset)
    let video = AVAssetReaderTrackOutput(track: track, outputSettings: [
        kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_32BGRA
    ])
    guard reader.canAdd(video) else { throw ProbeError("Décodage BGRA indisponible.") }
    reader.add(video)
    video.alwaysCopiesSampleData = false
    guard reader.startReading() else { throw reader.error ?? ProbeError("Échec du décodeur vidéo.") }
    defer { reader.cancelReading() }

    // Keep at most two decoded frames, in presentation order. An unknown duration ends at the next PTS.
    var held: CMSampleBuffer?
    var end = duration
    while let next = video.copyNextSampleBuffer() {
        let pts = CMSampleBufferGetPresentationTimeStamp(next)
        if pts > target { end = pts; break }
        held = next
    }
    if reader.status == .failed { throw reader.error ?? ProbeError("Décodage vidéo interrompu.") }
    guard let sample = held, let pixels = CMSampleBufferGetImageBuffer(sample) else {
        throw ProbeError("Aucune image décodée au point IN.")
    }
    let pts = CMSampleBufferGetPresentationTimeStamp(sample)
    let span = CMSampleBufferGetDuration(sample)
    if span.isNumeric && span > .zero { end = min(end, pts + span) }
    guard pts <= target && target < end else { throw ProbeError("Le point IN tombe dans une discontinuité.") }

    let width = CVPixelBufferGetWidth(pixels), height = CVPixelBufferGetHeight(pixels)
    guard CVPixelBufferLockBaseAddress(pixels, .readOnly) == kCVReturnSuccess else {
        throw ProbeError("Pixels indisponibles.")
    }
    defer { CVPixelBufferUnlockBaseAddress(pixels, .readOnly) }
    guard let base = CVPixelBufferGetBaseAddress(pixels) else { throw ProbeError("Surface vidéo absente.") }
    let row = CVPixelBufferGetBytesPerRow(pixels)
    var hash = SHA256()
    var alphaMin = UInt8.max, alphaMax = UInt8.min
    for y in 0..<height {
        let address = base.advanced(by: y * row)
        hash.update(data: Data(bytes: address, count: width * 4))
        let bytes = address.assumingMemoryBound(to: UInt8.self)
        for x in 0..<width {
            let alpha = bytes[x * 4 + 3]
            alphaMin = min(alphaMin, alpha)
            alphaMax = max(alphaMax, alpha)
        }
    }
    var result: [String: Any] = ["decodeur": "AVAssetReader", "largeur": width, "hauteur": height,
        "inMs": target.seconds * 1000, "ptsMs": pts.seconds * 1000, "finImageMs": end.seconds * 1000,
        "dureeMs": duration.seconds * 1000, "alphaMin": alphaMin, "alphaMax": alphaMax,
        "sha256BGRA": hash.finalize().map { String(format: "%02x", $0) }.joined()]
    if let audioTrack = try await asset.loadTracks(withMediaType: .audio).first {
        let audioReader = try AVAssetReader(asset: asset)
        let pcm = AVAssetReaderTrackOutput(track: audioTrack, outputSettings: [
            AVFormatIDKey: kAudioFormatLinearPCM, AVSampleRateKey: 48000, AVNumberOfChannelsKey: 2,
            AVLinearPCMBitDepthKey: 32, AVLinearPCMIsFloatKey: true, AVLinearPCMIsNonInterleaved: false])
        guard audioReader.canAdd(pcm) else { throw ProbeError("Décodage PCM indisponible.") }
        audioReader.add(pcm)
        audioReader.timeRange = CMTimeRange(start: target, duration: duration - target)
        guard audioReader.startReading(), let samples = pcm.copyNextSampleBuffer(),
              let desc = samples.formatDescription?.audioStreamBasicDescription,
              let block = samples.dataBuffer else { throw audioReader.error ?? ProbeError("Aucun PCM au point IN.") }
        let length = CMBlockBufferGetDataLength(block)
        var floats = [Float](repeating: 0, count: length / MemoryLayout<Float>.size)
        let copied = floats.withUnsafeMutableBytes { raw in
            CMBlockBufferCopyDataBytes(block, atOffset: 0, dataLength: length, destination: raw.baseAddress!)
        }
        guard copied == kCMBlockBufferNoErr else { throw ProbeError("Bloc PCM invalide.") }
        result["audio"] = ["frequenceHz": desc.mSampleRate, "canaux": desc.mChannelsPerFrame,
            "framesPCM": samples.numSamples, "ptsMs": samples.presentationTimeStamp.seconds * 1000,
            "cretePCM": floats.reduce(Float(0)) { max($0, abs($1)) }]
        audioReader.cancelReading()
    }
    return result
}

// Precompute short alpha masters outside the on-air renderer. Preserve exact PTS, VFR and straight PNG alpha.
// Both the disk producer and browser consumer bound their independent allocations.
func coversOutput(_ pixels: CVPixelBuffer) throws -> Bool {
    let width = CVPixelBufferGetWidth(pixels), height = CVPixelBufferGetHeight(pixels)
    // An aspect-fit source with letterboxing cannot fully cover the 16:9 output.
    guard width * 9 == height * 16 else { return false }
    guard CVPixelBufferLockBaseAddress(pixels, .readOnly) == kCVReturnSuccess else {
        throw ProbeError("Surface alpha inaccessible.")
    }
    defer { CVPixelBufferUnlockBaseAddress(pixels, .readOnly) }
    guard let base = CVPixelBufferGetBaseAddress(pixels) else { throw ProbeError("Pixels BGRA absents.") }
    for y in 0..<height {
        let row = base.advanced(by: y * CVPixelBufferGetBytesPerRow(pixels)).assumingMemoryBound(to: UInt8.self)
        for x in 0..<width where row[x * 4 + 3] != 255 { return false }
    }
    return true
}

func makeStinger(_ asset: AVAsset, directory: URL) async throws {
    guard let track = try await asset.loadTracks(withMediaType: .video).first else { throw ProbeError("Piste vidéo absente.") }
    let duration = try await asset.load(.duration)
    let formats = try await track.load(.formatDescriptions)
    guard formats.contains(where: { [kCMVideoCodecType_AppleProRes4444, kCMVideoCodecType_AppleProRes4444XQ].contains(CMFormatDescriptionGetMediaSubType($0)) })
        else { throw ProbeError("Pour un stinger MOV, utiliser un master ProRes 4444 ou 4444 XQ.") }
    let transform = try await track.load(.preferredTransform)
    guard transform.isIdentity else { throw ProbeError("Exporter le stinger dans son orientation finale.") }
    guard duration.isNumeric && duration.seconds > 0 && duration.seconds <= 10 else { throw ProbeError("Stinger MOV limité à dix secondes.") }
    let reader = try AVAssetReader(asset: asset)
    let output = AVAssetReaderTrackOutput(track: track, outputSettings: [kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_32BGRA])
    guard reader.canAdd(output) else { throw ProbeError("Décodage des trames ProRes indisponible.") }
    output.alwaysCopiesSampleData = false
    reader.add(output)
    guard reader.startReading() else { throw reader.error ?? ProbeError("Échec du décodeur ProRes.") }
    defer { reader.cancelReading() }
    var pts = [Double](), opaque = [Bool](), width = 0, height = 0, diskBytes = 0
    while let sample = output.copyNextSampleBuffer() {
        let start = sample.presentationTimeStamp.seconds * 1000
        guard start.isFinite, start >= 0, start < duration.seconds * 1000,
              (pts.last.map { start > $0 } ?? (start < 1)) else { throw ProbeError("Chronologie de stinger discontinue ou invalide.") }
        guard let buffer = sample.imageBuffer else { throw ProbeError("Trame ProRes absente.") }
        let w = CVPixelBufferGetWidth(buffer), h = CVPixelBufferGetHeight(buffer)
        guard w > 0 && h > 0 && w <= 1920 && h <= 1080 && (pts.isEmpty || (w == width && h == height)) else {
            throw ProbeError("Le master doit conserver le même format HD (1920 × 1080 maximum).")
        }
        let count = pts.count + 1
        guard count <= 300 && count * w * h * 4 <= 768 * 1024 * 1024 else { throw ProbeError("Stinger trop long pour le cache de trames (300 images, 768 Mio).") }
        let file = directory.appendingPathComponent(String(pts.count) + ".png")
        try autoreleasepool {
            var image: CGImage?
            guard VTCreateCGImageFromCVPixelBuffer(buffer, options: nil, imageOut: &image) == noErr, let image,
                  let target = CGImageDestinationCreateWithURL(file as CFURL, UTType.png.identifier as CFString, 1, nil) else {
                throw ProbeError("Impossible de convertir le ProRes en PNG alpha.")
            }
            CGImageDestinationAddImage(target, image, nil)
            guard CGImageDestinationFinalize(target) else { throw ProbeError("Impossible d’enregistrer la trame du stinger.") }
        }
        let bytes = try file.resourceValues(forKeys: [.fileSizeKey]).fileSize ?? 0
        diskBytes += bytes
        guard bytes > 0 && diskBytes <= 256 * 1024 * 1024 else { throw ProbeError("Limite du cache PNG atteinte (256 Mio).") }
        opaque.append(try coversOutput(buffer))
        pts.append(start)
        width = w
        height = h
    }
    guard reader.status == .completed && !pts.isEmpty else { throw reader.error ?? ProbeError("Stinger incomplet.") }
    var coverage = [[String: Double]]()
    for i in opaque.indices where opaque[i] {
        let end = i + 1 < pts.count ? pts[i + 1] : duration.seconds * 1000
        if i > 0 && opaque[i - 1] { coverage[coverage.count - 1]["outMs"] = end }
        else { coverage.append(["inMs": pts[i], "outMs": end]) }
    }
    let manifest: [String: Any] = ["version": 1, "coverage": coverage, "codec": "ProRes 4444", "width": width, "height": height,
                                    "durationMs": duration.seconds * 1000, "frames": pts, "encodedBytes": diskBytes]
    try JSONSerialization.data(withJSONObject: manifest, options: [.sortedKeys]).write(to: directory.appendingPathComponent("manifest.json"), options: .atomic)
}


func makePlayoutProxy(_ source: AVAsset, output: URL) async throws {
    guard let track = try await source.loadTracks(withMediaType: .video).first else {
        throw ProbeError("Le MOV ne contient aucune piste vidéo exploitable.")
    }
    let duration = try await source.load(.duration)
    guard duration.isNumeric && duration.seconds > 0 else { throw ProbeError("Durée vidéo inconnue.") }
    let size = try await track.load(.naturalSize)
    guard size.width > 0 && size.height > 0 else { throw ProbeError("Dimensions du master invalides.") }
    guard let exporter = AVAssetExportSession(asset: source, presetName: AVAssetExportPreset1920x1080),
          exporter.supportedFileTypes.contains(.mp4) else { throw ProbeError("Export vidéo AVC/AAC indisponible.") }
    exporter.outputFileType = .mp4
    exporter.outputURL = output
    exporter.shouldOptimizeForNetworkUse = true
    // Keep an explicit disk ceiling for workstation derivatives.
    exporter.fileLengthLimit = 8 * 1024 * 1024 * 1024
    await exporter.export()
    guard exporter.status == .completed else { throw exporter.error ?? ProbeError("Transcodage vidéo interrompu.") }
    let derived = AVURLAsset(url: output)
    let effective = try await derived.load(.duration)
    guard effective.isNumeric && abs(effective.seconds - duration.seconds) <= 0.05,
          let copy = try await derived.loadTracks(withMediaType: .video).first else {
        throw ProbeError("La durée du dérivé diffère de celle du master.")
    }
    let codec = try await copy.load(.formatDescriptions).first.map(CMFormatDescriptionGetMediaSubType)
    guard codec == kCMVideoCodecType_H264 else { throw ProbeError("Le dérivé ne contient pas la piste AVC attendue.") }
    let originalAudio = try await source.loadTracks(withMediaType: .audio)
    if !originalAudio.isEmpty {
        let proxyAudio = try await derived.loadTracks(withMediaType: .audio)
        guard !proxyAudio.isEmpty else { throw ProbeError("La piste audio est absente du dérivé.") }
    }
}

func fourCC(_ code: FourCharCode) -> String {
    let bytes = [24, 16, 8, 0].map { UInt8(truncatingIfNeeded: code >> $0) }
    return String(bytes: bytes, encoding: .ascii)?.trimmingCharacters(in: .whitespaces) ?? String(code)
}

func describeMedia(_ asset: AVAsset) async throws -> [String: Any] {
    guard let video = try await asset.loadTracks(withMediaType: .video).first else { throw ProbeError("Piste vidéo absente.") }
    let duration = try await asset.load(.duration)
    let size = try await video.load(.naturalSize)
    let transform = try await video.load(.preferredTransform)
    let bounds = CGRect(origin: .zero, size: size).applying(transform)
    let fps = try await video.load(.nominalFrameRate)
    guard duration.isNumeric && duration.seconds > 0 else { throw ProbeError("Durée vidéo inconnue.") }
    let videoFormat = try await video.load(.formatDescriptions).first
    var audio = [[String: Any]]()
    for track in try await asset.loadTracks(withMediaType: .audio) {
        guard let format = try await track.load(.formatDescriptions).first,
              let info = CMAudioFormatDescriptionGetStreamBasicDescription(format)?.pointee else { continue }
        audio.append(["codec": fourCC(CMFormatDescriptionGetMediaSubType(format)), "channels": Int(info.mChannelsPerFrame), "sampleRate": info.mSampleRate])
    }
    var result: [String: Any] = ["width": Int(bounds.width.rounded()), "height": Int(bounds.height.rounded()),
                                "durationMs": duration.seconds * 1000, "audio": audio]
    if let videoFormat { result["codec"] = fourCC(CMFormatDescriptionGetMediaSubType(videoFormat)) }
    if fps.isFinite && fps > 0 { result["nominalFps"] = fps }
    let generator = AVAssetImageGenerator(asset: asset)
    generator.appliesPreferredTrackTransform = true
    generator.maximumSize = CGSize(width: 240, height: 135)
    let at = CMTime(seconds: min(1, duration.seconds / 2), preferredTimescale: 1000)
    if let frame = try? generator.copyCGImage(at: at, actualTime: nil) {
        let data = NSMutableData()
        if let writer = CGImageDestinationCreateWithData(data, UTType.jpeg.identifier as CFString, 1, nil) {
            CGImageDestinationAddImage(writer, frame, [kCGImageDestinationLossyCompressionQuality: 0.75] as CFDictionary)
            if CGImageDestinationFinalize(writer) { result["thumbnail"] = "data:image/jpeg;base64," + (data as Data).base64EncodedString() }
        }
    }
    return result
}

do {
    if CommandLine.arguments.count == 3 && CommandLine.arguments[1] == "--describe" {
        let description = try await describeMedia(AVURLAsset(url: URL(fileURLWithPath: CommandLine.arguments[2])))
        print(String(decoding: try JSONSerialization.data(withJSONObject: description, options: [.sortedKeys]), as: UTF8.self))
        exit(0)
    }
    if CommandLine.arguments.count == 4 && CommandLine.arguments[1] == "--playout-proxy" {
        try await makePlayoutProxy(AVURLAsset(url: URL(fileURLWithPath: CommandLine.arguments[2])),
                                   output: URL(fileURLWithPath: CommandLine.arguments[3]))
        exit(0)
    }
    if CommandLine.arguments.count == 4 && CommandLine.arguments[1] == "--stinger" {
        try await makeStinger(AVURLAsset(url: URL(fileURLWithPath: CommandLine.arguments[2])),
                              directory: URL(fileURLWithPath: CommandLine.arguments[3], isDirectory: true))
        exit(0)
    }
    guard CommandLine.arguments.count == 3, let point = Double(CommandLine.arguments[2]), point.isFinite else {
        throw ProbeError("Usage : graphx-avframes fichier in-en-millisecondes ou --stinger fichier dossier")
    }
    let asset = AVURLAsset(url: URL(fileURLWithPath: CommandLine.arguments[1]))
    let result = try await probe(asset, at: CMTime(seconds: point / 1000, preferredTimescale: 1_000_000))
    let bytes = try JSONSerialization.data(withJSONObject: result, options: [.prettyPrinted, .sortedKeys])
    print(String(decoding: bytes, as: UTF8.self))
} catch {
    FileHandle.standardError.write(Data((error.localizedDescription + "\n").utf8))
    exit(1)
}
