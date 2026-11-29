import CoreGraphics
import CoreText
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
    try savePNG(context, to: url)
}

func savePNG(_ context: CGContext, to url: URL) throws {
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

func writeDmgBackground(scale: Int, to url: URL) throws {
    let width = 540
    let height = 380
    guard let context = CGContext(data: nil, width: width * scale, height: height * scale, bitsPerComponent: 8,
                                  bytesPerRow: 0, space: CGColorSpaceCreateDeviceRGB(),
                                  bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue) else {
        throw ArtworkError.renderFailed(url)
    }
    context.scaleBy(x: CGFloat(scale), y: CGFloat(scale))
    context.setFillColor(red: 1, green: 0.967, blue: 0.928, alpha: 1)
    context.fill(CGRect(x: 0, y: 0, width: width, height: height))

    context.setStrokeColor(red: 0.78, green: 0.43, blue: 0.56, alpha: 1)
    context.setLineWidth(3.5)
    context.setLineCap(.round)
    context.setLineJoin(.round)
    context.move(to: CGPoint(x: 216, y: 200))
    context.addLine(to: CGPoint(x: 322, y: 200))
    context.move(to: CGPoint(x: 308, y: 213))
    context.addLine(to: CGPoint(x: 322, y: 200))
    context.addLine(to: CGPoint(x: 308, y: 187))
    context.strokePath()

    let attributes: [NSAttributedString.Key: Any] = [
        NSAttributedString.Key(kCTFontAttributeName as String): CTFontCreateWithName("HelveticaNeue-Medium" as CFString, 13, nil),
        NSAttributedString.Key(kCTForegroundColorAttributeName as String): CGColor(red: 0.39, green: 0.24, blue: 0.22, alpha: 1),
    ]
    let caption = NSAttributedString(string: "首次打开请看 安装说明 · First launch: see the install guide", attributes: attributes)
    let line = CTLineCreateWithAttributedString(caption as CFAttributedString)
    let lineWidth = CTLineGetTypographicBounds(line, nil, nil, nil)
    context.textMatrix = .identity
    context.textPosition = CGPoint(x: (Double(width) - lineWidth) / 2, y: 35)
    CTLineDraw(line, context)
    try savePNG(context, to: url)
}

for scale in 1...2 {
    let suffix = scale == 2 ? "@2x" : ""
    try writeDmgBackground(scale: scale, to: assets.appendingPathComponent("dmg-background\(suffix).png"))
}
