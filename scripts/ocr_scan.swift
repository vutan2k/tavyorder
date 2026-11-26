import Foundation
import Vision
import AppKit

// Usage: ocr_scan <dir>  -> TSV: file \t hasHangul \t charCount \t text(1 line)
let args = CommandLine.arguments
guard args.count > 1 else { print("usage: ocr_scan <dir>"); exit(1) }
let dir = args[1]
let fm = FileManager.default
let files = (try? fm.contentsOfDirectory(atPath: dir))?.sorted() ?? []

func ocr(_ path: String) -> (Bool, Int, String) {
    guard let img = NSImage(contentsOfFile: path),
          let tiff = img.tiffRepresentation,
          let bmp = NSBitmapImageRep(data: tiff),
          let cg = bmp.cgImage else { return (false, 0, "") }
    let req = VNRecognizeTextRequest()
    req.recognitionLevel = .accurate
    req.recognitionLanguages = ["ko-KR", "vi-VN", "en-US"]
    req.usesLanguageCorrection = false
    let handler = VNImageRequestHandler(cgImage: cg, options: [:])
    try? handler.perform([req])
    var text = ""
    for obs in (req.results ?? []) {
        if let c = obs.topCandidates(1).first { text += c.string + " " }
    }
    let hasHangul = text.range(of: "\\p{Hangul}", options: .regularExpression) != nil
    let clean = text.replacingOccurrences(of: "\t", with: " ").replacingOccurrences(of: "\n", with: " ")
    return (hasHangul, text.count, String(clean.prefix(300)))
}

for f in files where !f.hasPrefix(".") {
    let p = (dir as NSString).appendingPathComponent(f)
    var isDir: ObjCBool = false
    if !fm.fileExists(atPath: p, isDirectory: &isDir) || isDir.boolValue { continue }
    let (h, n, t) = ocr(p)
    print("\(f)\t\(h ? 1 : 0)\t\(n)\t\(t)")
    fflush(stdout)
}
