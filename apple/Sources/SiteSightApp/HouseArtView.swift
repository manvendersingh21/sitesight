import SwiftUI

/// The green house illustration drawn behind the welcome screen, ported from Android's `HouseArt.kt`
/// (600×500 SVG viewBox).
struct HouseArtView: View {
    static let aspect: CGFloat = 600.0 / 500.0

    enum Shape {
        case path(String)
        case oval(CGRect)
    }

    enum Fill {
        case solid(UInt32)
        case wall
        case roof
    }

    struct HousePart {
        let shape: Shape
        let fill: Fill?
        let stroke: UInt32?
        let strokeWidth: CGFloat
        let roundCap: Bool
        let alpha: Double
    }

    static let parts: [HousePart] = [
        HousePart(shape: .oval(CGRect(x: 85.0, y: 369.0, width: 436.0, height: 96.0)), fill: .solid(0xB7C8AB), stroke: nil, strokeWidth: 0.0, roundCap: false, alpha: 0.35),
        HousePart(shape: .path("m112 390 196-99 212 101-198 88Z"), fill: .solid(0xCAD6B9), stroke: nil, strokeWidth: 0.0, roundCap: false, alpha: 1),
        HousePart(shape: .path("m144 239 178 86v118l-178-87Z"), fill: .wall, stroke: nil, strokeWidth: 0.0, roundCap: false, alpha: 1),
        HousePart(shape: .path("m322 325 146-76v117l-146 77Z"), fill: .solid(0xD9DFCA), stroke: nil, strokeWidth: 0.0, roundCap: false, alpha: 1),
        HousePart(shape: .path("m144 239 34-110 144 73v123Z"), fill: .solid(0xF5F4E7), stroke: nil, strokeWidth: 0.0, roundCap: false, alpha: 1),
        HousePart(shape: .path("m178 129 148-73 177 162-181 107Z"), fill: .roof, stroke: nil, strokeWidth: 0.0, roundCap: false, alpha: 1),
        HousePart(shape: .path("m122 241 49-132 155-76 194 184-17 9L325 56l-142 73-39 124Z"), fill: .solid(0x164F39), stroke: nil, strokeWidth: 0.0, roundCap: false, alpha: 1),
        HousePart(shape: .path("m196 132 144-69M217 153 145 190m95-17L382 97m-120 97 142-76m-120 97 142-76m-120 97 142-76m-120 97 142-76"), fill: nil, stroke: 0x7CAA89, strokeWidth: 2.0, roundCap: false, alpha: 0.35),
        HousePart(shape: .path("m396 105 27-13 25 13v75l-25 13-27-26Z"), fill: .solid(0xC5CFB9), stroke: nil, strokeWidth: 0.0, roundCap: false, alpha: 1),
        HousePart(shape: .path("m423 117 25-12v75l-25 13Z"), fill: .solid(0x9EB59B), stroke: nil, strokeWidth: 0.0, roundCap: false, alpha: 1),
        HousePart(shape: .path("m392 104 30-16 30 15-30 16Z"), fill: .solid(0xE9EADB), stroke: nil, strokeWidth: 0.0, roundCap: false, alpha: 1),
        HousePart(shape: .path("m170 265 49 24v54l-49-24Z"), fill: .solid(0xB7D7C4), stroke: 0xFFFEF5, strokeWidth: 7.0, roundCap: false, alpha: 1),
        HousePart(shape: .path("m195 277 0 54m-25-39 49 24"), fill: nil, stroke: 0xFFFEF5, strokeWidth: 4.0, roundCap: false, alpha: 1),
        HousePart(shape: .path("m253 305 43 21v102l-43-22Z"), fill: .solid(0x438062), stroke: nil, strokeWidth: 0.0, roundCap: false, alpha: 1),
        HousePart(shape: .path("m261 319 26 13v39l-26-13Z"), fill: .solid(0xBED8BF), stroke: nil, strokeWidth: 0.0, roundCap: false, alpha: 1),
        HousePart(shape: .path("m288 384 0 8"), fill: nil, stroke: 0xF3E2AC, strokeWidth: 4.0, roundCap: true, alpha: 1),
        HousePart(shape: .path("m349 329 37-19v50l-37 20Zm59-30 36-19v50l-36 19Z"), fill: .solid(0x97BAA2), stroke: 0xEDF0DF, strokeWidth: 6.0, roundCap: false, alpha: 1),
        HousePart(shape: .path("m368 319 0 51m58-61v31"), fill: nil, stroke: 0xEDF0DF, strokeWidth: 3.0, roundCap: false, alpha: 1),
        HousePart(shape: .path("m249 408 51 25 15 24-69-34Z"), fill: .solid(0xB9C2AB), stroke: nil, strokeWidth: 0.0, roundCap: false, alpha: 1),
        HousePart(shape: .path("m246 423 69 34v9l-69-33Z"), fill: .solid(0x9DA997), stroke: nil, strokeWidth: 0.0, roundCap: false, alpha: 1),
        HousePart(shape: .path("m373 392 42-21 37 18-41 23Z"), fill: .solid(0xF7F7EC), stroke: nil, strokeWidth: 0.0, roundCap: false, alpha: 1),
        HousePart(shape: .path("m373 392 38 20v42l-38-19Z"), fill: .solid(0xC6CEC0), stroke: nil, strokeWidth: 0.0, roundCap: false, alpha: 1),
        HousePart(shape: .path("m411 412 41-23v44l-41 21Z"), fill: .solid(0xA4B7A0), stroke: nil, strokeWidth: 0.0, roundCap: false, alpha: 1),
        HousePart(shape: .oval(CGRect(x: 392.0, y: 381.0, width: 40.0, height: 20.0)), fill: .solid(0x7A9580), stroke: nil, strokeWidth: 0.0, roundCap: false, alpha: 1),
        HousePart(shape: .oval(CGRect(x: 399.0, y: 385.0, width: 26.0, height: 12.0)), fill: nil, stroke: 0xC9D4C2, strokeWidth: 2.0, roundCap: false, alpha: 1),
        HousePart(shape: .path("m417 420 27-14m-27 21 27-14m-27 21 27-14"), fill: nil, stroke: 0x738F76, strokeWidth: 2.0, roundCap: false, alpha: 1),
        HousePart(shape: .path("M113 362v-75m-7 28 7 7 12-17"), fill: nil, stroke: 0x7D8E62, strokeWidth: 7.0, roundCap: true, alpha: 1),
        HousePart(shape: .oval(CGRect(x: 80.0, y: 231.0, width: 64.0, height: 96.0)), fill: .solid(0x749868), stroke: nil, strokeWidth: 0.0, roundCap: false, alpha: 1),
        HousePart(shape: .oval(CGRect(x: 81.0, y: 232.0, width: 42.0, height: 76.0)), fill: .solid(0x8AA879), stroke: nil, strokeWidth: 0.0, roundCap: false, alpha: 1),
        HousePart(shape: .path("M493 351v-56"), fill: nil, stroke: 0x7D8E62, strokeWidth: 6.0, roundCap: false, alpha: 1),
        HousePart(shape: .oval(CGRect(x: 469.0, y: 250.0, width: 48.0, height: 74.0)), fill: .solid(0x83A171), stroke: nil, strokeWidth: 0.0, roundCap: false, alpha: 1),
        HousePart(shape: .path("m158 380 64 31m-63-41 61 31"), fill: nil, stroke: 0x7D9C70, strokeWidth: 13.0, roundCap: true, alpha: 1),
        HousePart(shape: .path("m327 460 33 16m-7-29 33 16m-7-29 33 16"), fill: nil, stroke: 0xF3F1E4, strokeWidth: 10.0, roundCap: false, alpha: 1),
    ]

    var body: some View {
        Canvas { context, size in
            let scale = min(size.width / 600, size.height / 500)
            let dx = (size.width - 600 * scale) / 2
            let dy = size.height - 500 * scale
            context.translateBy(x: dx, y: dy)
            context.scaleBy(x: scale, y: scale)
            for part in Self.parts {
                let path: Path
                switch part.shape {
                case .path(let data): path = SVGPathParser.path(from: data)
                case .oval(let rect): path = Path(ellipseIn: rect)
                }
                var layer = context
                layer.opacity = part.alpha
                if let fill = part.fill {
                    layer.fill(path, with: Self.shading(for: fill))
                }
                if let stroke = part.stroke {
                    layer.stroke(
                        path,
                        with: .color(Self.color(stroke)),
                        style: StrokeStyle(lineWidth: part.strokeWidth, lineCap: part.roundCap ? .round : .butt)
                    )
                }
            }
        }
        .aspectRatio(Self.aspect, contentMode: .fit)
        .allowsHitTesting(false)
    }

    private static func color(_ hex: UInt32) -> Color {
        Color(
            red: Double((hex >> 16) & 0xFF) / 255,
            green: Double((hex >> 8) & 0xFF) / 255,
            blue: Double(hex & 0xFF) / 255
        )
    }

    private static func shading(for fill: Fill) -> GraphicsContext.Shading {
        switch fill {
        case .solid(let hex):
            return .color(color(hex))
        case .wall:
            return .linearGradient(
                Gradient(colors: [color(0xFFFEF8), color(0xE8E9D9)]),
                startPoint: CGPoint(x: 180, y: 200),
                endPoint: CGPoint(x: 350, y: 440)
            )
        case .roof:
            return .linearGradient(
                Gradient(colors: [color(0x3C795E), color(0x164C36)]),
                startPoint: CGPoint(x: 170, y: 80),
                endPoint: CGPoint(x: 470, y: 220)
            )
        }
    }
}

/// Minimal SVG path parser for the M/m, L/l, H/h, V/v and Z/z commands used by the house art.
enum SVGPathParser {
    static func path(from data: String) -> Path {
        var path = Path()
        var tokens: [String] = []
        var number = ""
        func flushNumber() {
            if !number.isEmpty {
                tokens.append(number)
                number = ""
            }
        }
        for ch in data {
            if "MmLlHhVvZz".contains(ch) {
                flushNumber()
                tokens.append(String(ch))
            } else if ch == "-" {
                if let last = number.last, last != "e" {
                    flushNumber()
                }
                number.append(ch)
            } else if ch == " " || ch == "," {
                flushNumber()
            } else {
                number.append(ch)
            }
        }
        flushNumber()

        var index = 0
        var command: Character = "M"
        var current = CGPoint.zero
        var start = CGPoint.zero
        func next() -> CGFloat {
            defer { index += 1 }
            return CGFloat(Double(tokens[index]) ?? 0)
        }
        while index < tokens.count {
            if let first = tokens[index].first, tokens[index].count == 1, "MmLlHhVvZz".contains(first) {
                command = first
                index += 1
                if command == "Z" || command == "z" {
                    path.closeSubpath()
                    current = start
                    continue
                }
            }
            guard index < tokens.count else { break }
            switch command {
            case "M", "m":
                let x = next(), y = next()
                current = command == "m" ? CGPoint(x: current.x + x, y: current.y + y) : CGPoint(x: x, y: y)
                path.move(to: current)
                start = current
                command = command == "m" ? "l" : "L"
            case "L", "l":
                let x = next(), y = next()
                current = command == "l" ? CGPoint(x: current.x + x, y: current.y + y) : CGPoint(x: x, y: y)
                path.addLine(to: current)
            case "H", "h":
                let x = next()
                current = CGPoint(x: command == "h" ? current.x + x : x, y: current.y)
                path.addLine(to: current)
            case "V", "v":
                let y = next()
                current = CGPoint(x: current.x, y: command == "v" ? current.y + y : y)
                path.addLine(to: current)
            default:
                index += 1
            }
        }
        return path
    }
}
