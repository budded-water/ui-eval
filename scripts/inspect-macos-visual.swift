import CoreGraphics
import CryptoKit
import Foundation
import ImageIO
import UniformTypeIdentifiers
import Vision

struct Box: Encodable {
    let x: Double
    let y: Double
    let width: Double
    let height: Double
}

struct TextObservation: Encodable {
    let value: String
    let confidence: Float
    let bounds: Box
}

struct Inspection: Encodable {
    let format = "macos-vision-srgb/1"
    let sourceSha256: String
    let pngSha256: String
    let width: Int
    let height: Int
    let language: String?
    let recognitionRevision: Int?
    let operatingSystem: String
    let text: [TextObservation]
}

enum InspectionError: LocalizedError {
    case usage
    case invalidImage
    case unsupportedPrecision
    case unsupportedOrientation
    case translucentImage
    case unsupportedLanguage
    case conversionFailed

    var errorDescription: String? {
        switch self {
        case .usage: "Usage: inspect-macos-visual <input.png> <normalized.png> <receipt.json> <language|--pixels-only>"
        case .invalidImage: "Expected a bounded, single-frame, non-interlaced PNG."
        case .translucentImage: "Use an opaque screenshot for macOS color normalization."
        case .unsupportedPrecision: "16-bit PNGs must be captured in an 8-bit sRGB mode for comparison."
        case .unsupportedOrientation: "Capture an upright PNG for comparison."
        case .unsupportedLanguage: "The requested Vision recognition language is not supported."
        case .conversionFailed: "Unable to produce an sRGB PNG."
        }
    }
}

func digest(_ data: Data) -> String {
    SHA256.hash(data: data).map { String(format: "%02x", $0) }.joined()
}

func resolvedLocation(_ path: String) -> URL {
    let url = URL(fileURLWithPath: path).standardizedFileURL
    let directory = url.deletingLastPathComponent().resolvingSymlinksInPath()
    return directory.appendingPathComponent(url.lastPathComponent).resolvingSymlinksInPath()
}

func walkPngChunks(_ png: Data, visit: (String, Range<Int>) throws -> Void) throws {
    let signatureSize = 8
    let framingSize = 12
    guard png.prefix(signatureSize).elementsEqual([137, 80, 78, 71, 13, 10, 26, 10])
    else { throw InspectionError.invalidImage }
    var offset = signatureSize
    while offset < png.count {
        guard png.count - offset >= framingSize else { throw InspectionError.invalidImage }
        let length = png[offset..<(offset + 4)].reduce(0) { ($0 << 8) | Int($1) }
        guard length <= png.count - offset - framingSize,
              let tag = String(bytes: png[(offset + 4)..<(offset + 8)], encoding: .ascii)
        else { throw InspectionError.invalidImage }
        let end = offset + framingSize + length
        try visit(tag, offset..<end)
        offset = end
    }
}

func removeEncoderExif(_ png: Data) throws -> Data {
    // ImageIO may add an EXIF chunk even without source metadata. The rendered
    // pixels are already upright, so the normalized evidence needs no EXIF.
    var output = Data(png.prefix(8))
    try walkPngChunks(png) { tag, range in
        if tag != "eXIf" { output.append(contentsOf: png[range]) }
    }
    return output
}

func recognize(_ image: CGImage, language: String) throws -> (Int, [TextObservation]) {
    let request = VNRecognizeTextRequest()
    request.recognitionLevel = .accurate
    request.usesLanguageCorrection = false
    let supported = try request.supportedRecognitionLanguages()
    guard supported.contains(language) else { throw InspectionError.unsupportedLanguage }
    request.recognitionLanguages = language == "en-US" ? [language] : [language, "en-US"]
    try VNImageRequestHandler(cgImage: image).perform([request])
    let observations = (request.results ?? []).compactMap { result -> TextObservation? in
        guard let text = result.topCandidates(1).first else { return nil }
        let bounds = result.boundingBox.intersection(CGRect(x: 0, y: 0, width: 1, height: 1))
        guard !bounds.isNull && !bounds.isEmpty else { return nil }
        return TextObservation(
            value: text.string, confidence: text.confidence,
            bounds: Box(x: max(0, bounds.minX), y: max(0, 1 - bounds.maxY),
                        width: min(1, bounds.width), height: min(1, bounds.height))
        )
    }
    return (request.revision, observations)
}

func inspect() throws {
    let args = Array(CommandLine.arguments.dropFirst())
    guard args.count == 4 else { throw InspectionError.usage }
    let input = resolvedLocation(args[0])
    let output = resolvedLocation(args[1])
    let receipt = resolvedLocation(args[2])
    let language = args[3] == "--pixels-only" ? nil : args[3]
    let distinctPaths = Set([input, output, receipt].map {
        $0.path.precomposedStringWithCanonicalMapping.lowercased()
    })
    guard distinctPaths.count == 3 else { throw InspectionError.usage }

    let handle = try FileHandle(forReadingFrom: input)
    defer { try? handle.close() }
    let maximumBytes = 24 * 1024 * 1024
    let bytes = try handle.read(upToCount: maximumBytes + 1) ?? Data()
    guard (33...maximumBytes).contains(bytes.count), bytes[28] == 0,
          bytes.suffix(12).elementsEqual([0, 0, 0, 0, 73, 69, 78, 68, 174, 66, 96, 130])
    else { throw InspectionError.invalidImage }
    var imageData = false
    try walkPngChunks(bytes) { tag, _ in
        if ["acTL", "fcTL", "fdAT"].contains(tag) || (imageData && ["tRNS", "PLTE"].contains(tag)) {
            throw InspectionError.invalidImage
        }
        if tag == "IDAT" { imageData = true }
    }
    guard let source = CGImageSourceCreateWithData(bytes as CFData, nil),
          CGImageSourceGetType(source) as String? == UTType.png.identifier,
          CGImageSourceGetStatus(source) == .statusComplete,
          CGImageSourceGetCount(source) == 1,
          let properties = CGImageSourceCopyPropertiesAtIndex(source, 0, nil) as NSDictionary?,
          let width = properties[kCGImagePropertyPixelWidth] as? Int,
          let height = properties[kCGImagePropertyPixelHeight] as? Int,
          (1...4096).contains(width), (1...4096).contains(height),
          let image = CGImageSourceCreateImageAtIndex(source, 0, nil),
          CGImageSourceGetStatusAtIndex(source, 0) == .statusComplete else {
        throw InspectionError.invalidImage
    }

    guard bytes[24] != 16, image.bitsPerComponent <= 8
    else { throw InspectionError.unsupportedPrecision }
    guard (properties[kCGImagePropertyOrientation] as? Int ?? 1) == 1
    else { throw InspectionError.unsupportedOrientation }

    guard let space = CGColorSpace(name: CGColorSpace.sRGB),
          let context = CGContext(data: nil, width: width, height: height,
                                  bitsPerComponent: 8, bytesPerRow: width * 4,
                                  space: space, bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)
    else { throw InspectionError.conversionFailed }
    context.interpolationQuality = .none
    context.draw(image, in: CGRect(x: 0, y: 0, width: width, height: height))
    guard let rgba = context.data?.assumingMemoryBound(to: UInt8.self)
    else { throw InspectionError.conversionFailed }
    for alpha in stride(from: 3, to: width * height * 4, by: 4) {
        guard rgba[alpha] == 255 else { throw InspectionError.translucentImage }
    }
    guard let normalized = context.makeImage(),
          let png = CFDataCreateMutable(nil, 0),
          let destination = CGImageDestinationCreateWithData(png, UTType.png.identifier as CFString, 1, nil)
    else { throw InspectionError.conversionFailed }
    CGImageDestinationAddImage(destination, normalized, nil)
    guard CGImageDestinationFinalize(destination) else { throw InspectionError.conversionFailed }

    let observations = try language.map { try recognize(normalized, language: $0) }
    let normalizedBytes = try removeEncoderExif(png as Data)
    let record = Inspection(
        sourceSha256: digest(bytes), pngSha256: digest(normalizedBytes), width: width, height: height,
        language: language, recognitionRevision: observations?.0,
        operatingSystem: ProcessInfo.processInfo.operatingSystemVersionString, text: observations?.1 ?? []
    )
    let encoder = JSONEncoder()
    encoder.outputFormatting = [.prettyPrinted, .sortedKeys]
    try normalizedBytes.write(to: output, options: .atomic)
    try encoder.encode(record).write(to: receipt, options: .atomic)
}

do {
    try inspect()
} catch {
    FileHandle.standardError.write(Data("Visual inspection: \(error.localizedDescription)\n".utf8))
    exit(2)
}
