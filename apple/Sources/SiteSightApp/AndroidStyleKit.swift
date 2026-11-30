import SiteSightCore
import SwiftUI

/// SiteSight's shared look (Christmas red and white), matching the Android app's `SiteSightColors` and `AuroraPalette`.
/// Role names are kept from the original palette: `emerald` is now the primary red, `sky` holly green, `violet` gold.
enum SiteSightPalette {
    static let emerald = Color(red: 0xBA / 255, green: 0x08 / 255, blue: 0x14 / 255)
    static let emeraldBright = Color(red: 0xED / 255, green: 0x0F / 255, blue: 0x1E / 255)
    static let sky = Color(red: 0x19 / 255, green: 0xB1 / 255, blue: 0x5B / 255)
    static let violet = Color(red: 0xCB / 255, green: 0x95 / 255, blue: 0x0B / 255)
    static let amber = Color(red: 0xF5 / 255, green: 0x9E / 255, blue: 0x0B / 255)
    static let coral = Color(red: 0xF4 / 255, green: 0x3F / 255, blue: 0x5E / 255)
    static let deepPine = Color(red: 0x20 / 255, green: 0x1D / 255, blue: 0x1D / 255)
    static let textPrimary = Color(red: 0x1E / 255, green: 0x1A / 255, blue: 0x1A / 255)
    static let textSecondary = Color(red: 0x6D / 255, green: 0x60 / 255, blue: 0x60 / 255)
    static let borderMuted = Color(red: 0xE8 / 255, green: 0xE5 / 255, blue: 0xE5 / 255)
    static let baseTop = Color(red: 0xFF / 255, green: 0xF8 / 255, blue: 0xF8 / 255)
    static let frost = Color.white.opacity(0.88)
    static let frostBar = Color.white.opacity(0.8)
    static let frostBorder = Color.white.opacity(0.6)
    static let primaryGradient = [emeraldBright, emerald]
    static let violetGradient = [violet, amber]
    static let headlineGradient = [emeraldBright, violet, emerald]

    static func tradeAccent(_ trade: ServiceTrade) -> Color {
        switch trade {
        case .electrical: return amber
        case .plumbing: return sky
        case .hvac: return emerald
        }
    }
}

/// Animated aurora blobs plus diagonal stripes, the same background the Android app draws.
struct AuroraBackgroundView: View {
    var intensity: Double = 0.35
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    private struct Blob {
        let color: Color
        let anchorX: Double
        let anchorY: Double
        let radius: Double
        let driftX: Double
        let driftY: Double
        let period: Double
        let alpha: Double
    }

    private static let blobs: [Blob] = [
        Blob(color: SiteSightPalette.emeraldBright, anchorX: 0.12, anchorY: 0.10, radius: 0.85, driftX: 0.10, driftY: 0.06, period: 21, alpha: 0.42),
        Blob(color: SiteSightPalette.coral, anchorX: 0.92, anchorY: 0.22, radius: 0.80, driftX: 0.08, driftY: 0.08, period: 24, alpha: 0.40),
        Blob(color: SiteSightPalette.violet, anchorX: 0.80, anchorY: 0.78, radius: 0.90, driftX: 0.10, driftY: 0.05, period: 27, alpha: 0.38),
        Blob(color: SiteSightPalette.amber, anchorX: 0.05, anchorY: 0.62, radius: 0.70, driftX: 0.07, driftY: 0.07, period: 23, alpha: 0.32),
        Blob(color: SiteSightPalette.coral, anchorX: 0.48, anchorY: 0.98, radius: 0.65, driftX: 0.09, driftY: 0.04, period: 29, alpha: 0.26),
    ]

    var body: some View {
        TimelineView(.animation(minimumInterval: 1.0 / 30.0, paused: reduceMotion)) { timeline in
            let seconds = timeline.date.timeIntervalSinceReferenceDate
            Canvas { context, size in
                context.fill(
                    Path(CGRect(origin: .zero, size: size)),
                    with: .linearGradient(
                        Gradient(colors: [SiteSightPalette.baseTop, .white]),
                        startPoint: .zero,
                        endPoint: CGPoint(x: 0, y: size.height)
                    )
                )
                let span = max(1, min(size.width, size.height))
                let level = min(max(intensity, 0), 1)
                for blob in Self.blobs {
                    let phase = reduceMotion ? 0.5 : (seconds.truncatingRemainder(dividingBy: blob.period) / blob.period)
                    let angle = phase * 2 * .pi
                    let center = CGPoint(
                        x: size.width * (blob.anchorX + blob.driftX * cos(angle)),
                        y: size.height * (blob.anchorY + blob.driftY * sin(angle))
                    )
                    let radius = span * blob.radius
                    let peak = blob.alpha * level
                    let rect = CGRect(x: center.x - radius, y: center.y - radius, width: radius * 2, height: radius * 2)
                    context.fill(
                        Path(ellipseIn: rect),
                        with: .radialGradient(
                            Gradient(stops: [
                                .init(color: blob.color.opacity(peak), location: 0),
                                .init(color: blob.color.opacity(peak * 0.7), location: 0.35),
                                .init(color: blob.color.opacity(peak * 0.3), location: 0.65),
                                .init(color: blob.color.opacity(0), location: 1),
                            ]),
                            center: center,
                            startRadius: 0,
                            endRadius: radius
                        )
                    )
                }
                drawStripes(context: context, size: size, level: level)
                if !reduceMotion {
                    Self.drawSnow(context: context, size: size, seconds: seconds)
                }
            }
        }
        .ignoresSafeArea()
        .allowsHitTesting(false)
    }

    /// Gentle falling snow: deterministic flakes that drift down and sway, wrapping at the bottom.
    private static let flakes: [(x: Double, speed: Double, size: Double, sway: Double, phase: Double)] = (0..<46).map { index in
        let seed = Double(index)
        return (
            x: (seed * 0.6180339887).truncatingRemainder(dividingBy: 1),
            speed: 0.025 + (seed * 0.37).truncatingRemainder(dividingBy: 1) * 0.04,
            size: 2.5 + (seed * 0.73).truncatingRemainder(dividingBy: 1) * 4.5,
            sway: 8 + (seed * 0.29).truncatingRemainder(dividingBy: 1) * 18,
            phase: (seed * 0.91).truncatingRemainder(dividingBy: 1)
        )
    }

    private static func drawSnow(context: GraphicsContext, size: CGSize, seconds: Double) {
        let flakeColor = Color(red: 0.78, green: 0.80, blue: 0.86)
        for flake in flakes {
            let progress = (flake.phase + seconds * flake.speed).truncatingRemainder(dividingBy: 1)
            let y = progress * (size.height + 20) - 10
            let x = flake.x * size.width + sin(seconds * 0.8 + flake.phase * 6.28) * flake.sway
            let rect = CGRect(x: x, y: y, width: flake.size, height: flake.size)
            context.fill(Path(ellipseIn: rect), with: .color(flakeColor.opacity(0.75)))
        }
    }

    private func drawStripes(context: GraphicsContext, size: CGSize, level: Double) {
        var stripes = context
        let spacing: CGFloat = 26
        let stripe: CGFloat = 9
        let diagonal = hypot(size.width, size.height)
        let count = Int(diagonal * 2 / spacing) + 2
        let accents = [SiteSightPalette.emeraldBright, SiteSightPalette.emerald, SiteSightPalette.sky]
        stripes.translateBy(x: size.width / 2, y: size.height / 2)
        stripes.rotate(by: .degrees(45))
        stripes.translateBy(x: -size.width / 2, y: -size.height / 2)
        let startX = size.width / 2 - diagonal
        let top = size.height / 2 - diagonal
        for index in 0..<count {
            let x = startX + CGFloat(index) * spacing
            let color = index % 5 == 0
                ? accents[(index / 5) % accents.count].opacity(0.09 * level)
                : Color.white.opacity(0.22 * level)
            stripes.fill(Path(CGRect(x: x, y: top, width: stripe, height: diagonal * 2)), with: .color(color))
        }
    }
}

/// Floating trade icons (bolt, water drop, flame) used on the welcome and sign-in screens.
struct FloatingTradeIconsView: View {
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    private struct Item {
        let symbol: String
        let tint: Color
        let x: Double
        let y: Double
        let size: CGFloat
        let period: Double
    }

    private static let items: [Item] = [
        Item(symbol: "snowflake", tint: SiteSightPalette.emerald, x: 0.10, y: 0.14, size: 34, period: 6.2),
        Item(symbol: "gift.fill", tint: SiteSightPalette.sky, x: 0.82, y: 0.10, size: 30, period: 7.4),
        Item(symbol: "star.fill", tint: SiteSightPalette.violet, x: 0.86, y: 0.70, size: 32, period: 6.8),
        Item(symbol: "tree.fill", tint: SiteSightPalette.sky, x: 0.08, y: 0.82, size: 26, period: 8.0),
        Item(symbol: "bell.fill", tint: SiteSightPalette.emeraldBright, x: 0.52, y: 0.93, size: 24, period: 7.0),
    ]

    var body: some View {
        GeometryReader { geo in
            TimelineView(.animation(minimumInterval: 1.0 / 30.0, paused: reduceMotion)) { timeline in
                let seconds = timeline.date.timeIntervalSinceReferenceDate
                ZStack {
                    ForEach(Array(Self.items.enumerated()), id: \.offset) { _, item in
                        let shift = reduceMotion ? 0 : sin(seconds / item.period * 2 * .pi)
                        Image(systemName: item.symbol)
                            .font(.system(size: item.size * 0.8, weight: .semibold))
                            .foregroundStyle(item.tint)
                            .frame(width: item.size * 2, height: item.size * 2)
                            .background(SiteSightPalette.frost, in: RoundedRectangle(cornerRadius: 16))
                            .overlay(RoundedRectangle(cornerRadius: 16).stroke(SiteSightPalette.frostBorder, lineWidth: 1))
                            .shadow(color: item.tint.opacity(0.35), radius: 10)
                            .rotationEffect(.degrees(shift * 8))
                            .position(x: geo.size.width * item.x, y: geo.size.height * item.y + shift * 14)
                    }
                }
            }
        }
        .ignoresSafeArea()
        .allowsHitTesting(false)
    }
}

/// Frosted white card with a soft colored shadow, like Android's `FrostedCard`.
struct FrostedSurface: ViewModifier {
    var cornerRadius: CGFloat = 20
    var accent: Color = SiteSightPalette.violet

    func body(content: Content) -> some View {
        content
            .background(SiteSightPalette.frost, in: RoundedRectangle(cornerRadius: cornerRadius, style: .continuous))
            .overlay(
                RoundedRectangle(cornerRadius: cornerRadius, style: .continuous)
                    .stroke(SiteSightPalette.frostBorder, lineWidth: 1)
            )
            .shadow(color: accent.opacity(0.18), radius: 8, x: 0, y: 3)
    }
}

extension View {
    func frostedSurface(cornerRadius: CGFloat = 20, accent: Color = SiteSightPalette.violet) -> some View {
        modifier(FrostedSurface(cornerRadius: cornerRadius, accent: accent))
    }

    /// Clears list/form backgrounds so the aurora shows through, as on Android.
    func auroraScreen(intensity: Double = 0.35) -> some View {
        self
            .scrollContentBackground(.hidden)
            .background(AuroraBackgroundView(intensity: intensity))
    }
}

/// Emerald→sky gradient button, like Android's `GradientButton`.
struct GradientButtonStyle: ButtonStyle {
    var colors: [Color] = SiteSightPalette.primaryGradient
    var cornerRadius: CGFloat = 14
    @Environment(\.isEnabled) private var isEnabled

    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .font(.subheadline.weight(.semibold))
            .foregroundStyle(.white)
            .padding(.vertical, 12)
            .padding(.horizontal, 14)
            .frame(maxWidth: .infinity)
            .background(
                LinearGradient(
                    colors: isEnabled ? colors : [Color.gray.opacity(0.6), Color.gray.opacity(0.5)],
                    startPoint: .leading,
                    endPoint: .trailing
                ),
                in: RoundedRectangle(cornerRadius: cornerRadius, style: .continuous)
            )
            .shadow(color: (colors.first ?? .clear).opacity(isEnabled ? 0.35 : 0), radius: 6, y: 3)
            .scaleEffect(configuration.isPressed ? 0.97 : 1)
            .animation(.easeOut(duration: 0.12), value: configuration.isPressed)
    }
}

/// Outlined accent button (Android's violet "AI receptionist" button).
struct OutlineAccentButtonStyle: ButtonStyle {
    var color: Color = SiteSightPalette.violet
    var cornerRadius: CGFloat = 14

    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .font(.subheadline.weight(.semibold))
            .foregroundStyle(color)
            .padding(.vertical, 12)
            .padding(.horizontal, 14)
            .frame(maxWidth: .infinity)
            .background(Color.white.opacity(0.6), in: RoundedRectangle(cornerRadius: cornerRadius, style: .continuous))
            .overlay(RoundedRectangle(cornerRadius: cornerRadius, style: .continuous).stroke(color, lineWidth: 1))
            .scaleEffect(configuration.isPressed ? 0.97 : 1)
            .animation(.easeOut(duration: 0.12), value: configuration.isPressed)
    }
}

/// Round initials avatar tinted by trade.
struct InitialsAvatar: View {
    let name: String
    var accent: Color = SiteSightPalette.emerald
    var size: CGFloat = 48

    var body: some View {
        let letters = name.split(separator: " ").prefix(2).compactMap { $0.first }.map(String.init).joined().uppercased()
        Text(letters.isEmpty ? "?" : letters)
            .font(.system(size: size * 0.36, weight: .bold))
            .foregroundStyle(.white)
            .frame(width: size, height: size)
            .background(
                LinearGradient(colors: [accent, accent.opacity(0.75)], startPoint: .topLeading, endPoint: .bottomTrailing),
                in: Circle()
            )
    }
}

/// Small rounded status pill (ETA, urgency, call state).
struct StatusPill: View {
    let text: String
    var background: Color = SiteSightPalette.emerald.opacity(0.12)
    var foreground: Color = SiteSightPalette.emerald

    var body: some View {
        Text(text)
            .font(.caption.weight(.semibold))
            .padding(.horizontal, 10)
            .padding(.vertical, 5)
            .background(background, in: Capsule())
            .foregroundStyle(foreground)
    }
}

/// Friendly empty state, like Android's `EmptyState`.
struct SiteSightEmptyState: View {
    let title: String
    let message: String
    var symbol: String = "sparkles"

    var body: some View {
        VStack(spacing: 8) {
            Image(systemName: symbol)
                .font(.title2)
                .foregroundStyle(SiteSightPalette.violet)
            Text(title)
                .font(.headline)
                .foregroundStyle(SiteSightPalette.textPrimary)
            Text(message)
                .font(.subheadline)
                .foregroundStyle(SiteSightPalette.textSecondary)
                .multilineTextAlignment(.center)
        }
        .padding(24)
        .frame(maxWidth: .infinity)
        .frostedSurface()
    }
}

/// Santa's sleigh and reindeer gliding across the sky on the welcome screen (Christmas theme).
struct SantaSleighView: View {
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    var period: Double = 16

    var body: some View {
        GeometryReader { geo in
            TimelineView(.animation(minimumInterval: 1.0 / 30.0, paused: reduceMotion)) { timeline in
                let seconds = timeline.date.timeIntervalSinceReferenceDate
                let progress = reduceMotion ? 0.5 : (seconds.truncatingRemainder(dividingBy: period) / period)
                let travel = geo.size.width + 240
                Text("🦌🦌🛷🎅")
                    .font(.system(size: 30))
                    .fixedSize()
                    .position(
                        x: geo.size.width + 120 - travel * progress,
                        y: 70 + sin(progress * 6 * .pi) * 10
                    )
                    .accessibilityLabel("Santa's sleigh")
            }
        }
        .allowsHitTesting(false)
    }
}

/// "Ho ho ho" greeting chip shown on the welcome screen.
struct SantaGreetingChip: View {
    var body: some View {
        HStack(spacing: 6) {
            Text("🎅")
            Text("Ho ho ho! Merry Christmas from SiteSight")
                .font(.system(size: 13, weight: .semibold))
                .foregroundStyle(SiteSightPalette.emerald)
        }
        .padding(.horizontal, 14)
        .padding(.vertical, 7)
        .background(Color.white.opacity(0.9), in: Capsule())
        .overlay(Capsule().stroke(SiteSightPalette.emerald.opacity(0.25), lineWidth: 1))
    }
}
