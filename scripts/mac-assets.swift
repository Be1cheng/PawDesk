import CoreGraphics
import Foundation
import ImageIO
import UniformTypeIdentifiers

enum ArtworkError: Error {
    case unreadable(URL)
    case renderFailed(URL)
    case writeFailed(URL)
    case iconutilFailed(Int32)
}

let assets = URL(fileURLWithPath: "assets", isDirectory: true)

func readImage(at url: URL) throws -> CGImage {
    guard let source = CGImageSourceCreateWithURL(url as CFURL, nil),
          let image = CGImageSourceCreateImageAtIndex(source, 0, nil) else {
        throw ArtworkError.unreadable(url)
    }
    return image
}

func writePNG(_ source: CGImage, width: Int, height: Int, to url: URL, template: Bool = false) throws {
    guard let context = CGContext(data: nil, width: width, height: height, bitsPerComponent: 8,
                                  bytesPerRow: 0, space: CGColorSpaceCreateDeviceRGB(),
                                  bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue) else {
        throw ArtworkError.renderFailed(url)
    }
    let bounds = CGRect(x: 0, y: 0, width: width, height: height)
    context.interpolationQuality = .high
    context.draw(source, in: bounds)
    if template {
        context.setBlendMode(.sourceIn)
        context.setFillColor(red: 0, green: 0, blue: 0, alpha: 1)
        context.fill(bounds)
    }
    guard let image = context.makeImage(),
          let output = CGImageDestinationCreateWithURL(url as CFURL, UTType.png.identifier as CFString, 1, nil) else {
        throw ArtworkError.writeFailed(url)
    }
    CGImageDestinationAddImage(output, image, nil)
    guard CGImageDestinationFinalize(output) else { throw ArtworkError.writeFailed(url) }
}

for suffix in ["", "@2x"] {
    let tray = try readImage(at: assets.appendingPathComponent("tray\(suffix).png"))
    let output = assets.appendingPathComponent("trayTemplate\(suffix).png")
    try writePNG(tray, width: tray.width, height: tray.height, to: output, template: true)
}

func writeAppIcon() throws {
    let source = try readImage(at: assets.appendingPathComponent("icon.png"))
    let files = FileManager.default
    let iconset = files.temporaryDirectory.appendingPathComponent("PawDesk-\(UUID()).iconset", isDirectory: true)
    try files.createDirectory(at: iconset, withIntermediateDirectories: false)
    defer { try? files.removeItem(at: iconset) }

    for points in [16, 32, 128, 256, 512] {
        for scale in 1...2 {
            let suffix = scale == 2 ? "@2x" : ""
            let output = iconset.appendingPathComponent("icon_\(points)x\(points)\(suffix).png")
            try writePNG(source, width: points * scale, height: points * scale, to: output)
        }
    }

    let iconutil = Process()
    iconutil.executableURL = URL(fileURLWithPath: "/usr/bin/iconutil")
    iconutil.arguments = ["-c", "icns", "-o", assets.appendingPathComponent("icon.icns").path, iconset.path]
    try iconutil.run()
    iconutil.waitUntilExit()
    guard iconutil.terminationStatus == 0 else { throw ArtworkError.iconutilFailed(iconutil.terminationStatus) }
}

try writeAppIcon()
