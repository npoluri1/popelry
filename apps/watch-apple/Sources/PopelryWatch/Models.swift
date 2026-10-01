import Foundation

/// One ranked expert, as the matching engine returns it.
///
/// Mirrors `RankedExpert` in `apps/mobile-rn/src/api.ts` and the backend's
/// expert-card view: the watch consumes the same contract the phone does, so a
/// field that exists on one client and not another is a contract bug, not a
/// platform difference. Only the fields a glanceable card renders are decoded.
public struct WatchExpert: Equatable, Codable, Sendable {
    public let expertId: String
    public let name: String
    public let headline: String
    public let score: Double
    public let availableNow: Bool
    public let pricePerMinuteMinor: Int?
    public let currency: String?
    public let ratingAvg: Double
    public let ratingCount: Int

    public init(
        expertId: String,
        name: String,
        headline: String,
        score: Double,
        availableNow: Bool,
        pricePerMinuteMinor: Int?,
        currency: String?,
        ratingAvg: Double,
        ratingCount: Int
    ) {
        self.expertId = expertId
        self.name = name
        self.headline = headline
        self.score = score
        self.availableNow = availableNow
        self.pricePerMinuteMinor = pricePerMinuteMinor
        self.currency = currency
        self.ratingAvg = ratingAvg
        self.ratingCount = ratingCount
    }
}

/// Server-driven decoder snake_case, matching the platform envelope exactly.
extension WatchExpert: DecodingKeyMapped {}

public protocol DecodingKeyMapped: Decodable {}

// MARK: - Match result

/// The ranked list the intake returns, plus the two flags the watch must show
/// honestly: `degraded` (order is not personalised) and `noSupply`.
public struct WatchMatch: Equatable, Sendable {
    public let experts: [WatchExpert]
    public let considered: Int
    public let noSupply: Bool
    public let degraded: Bool

    public init(experts: [WatchExpert], considered: Int, noSupply: Bool, degraded: Bool) {
        self.experts = experts
        self.considered = considered
        self.noSupply = noSupply
        self.degraded = degraded
    }
}

// MARK: - Formatting

/// Display formatting for glance-sized surfaces.
///
/// Money lives here rather than in the view so a formatting change cannot
/// desync between the complication and the list.
public enum WatchFormatting {
    /// `2500, "INR"` -> "₹25/min". Returns nil when there is no price, because
    /// "free" and "unknown" must render differently.
    public static func priceLabel(minor: Int?, currency: String?) -> String? {
        guard let minor, minor > 0 else { return nil }
        let major = Double(minor) / 100.0
        let symbol = currencySymbol(currency)
        let text = major == major.rounded()
            ? String(format: "%.0f", major)
            : String(format: "%.2f", major)
        return "\(symbol)\(text)/min"
    }

    /// A plain amount with no per-minute suffix: `75000, "INR"` -> "₹750".
    /// Used by the cost estimate (E1), where the figure is a total, not a rate.
    public static func amountLabel(minor: Int?, currency: String?) -> String? {
        guard let minor, minor >= 0 else { return nil }
        let major = Double(minor) / 100.0
        let symbol = currencySymbol(currency)
        let number = major == major.rounded()
            ? String(format: "%.0f", major)
            : String(format: "%.2f", major)
        return symbol.isEmpty ? number : "\(symbol)\(number)"
    }

    public static func currencySymbol(_ code: String?) -> String {
        switch code {
        case "INR": return "₹"
        case "SGD": return "S$"
        default: return ""
        }
    }

    /// Stars render as text on the watch; a half star is not legible at this size.
    public static func ratingLabel(avg: Double, count: Int) -> String? {
        guard count > 0 else { return nil }
        return String(format: "%.1f★ (%d)", avg, count)
    }
}
