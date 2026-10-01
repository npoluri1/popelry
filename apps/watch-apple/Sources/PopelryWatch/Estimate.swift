import Foundation

/// One server-resolved cost estimate (E1).
///
/// Mirrors `apps/web/src/lib/pricing.ts` and the phones. The watch shows the total
/// for a default duration; it computes nothing. Non-negotiable rule 1: a
/// client-computed quote can drift from the charge, and a quote that does not equal
/// the charge is worse than no quote.
public struct WatchEstimate: Equatable, Sendable {
    public let totalMinor: Int
    public let currency: String
    public let quantity: Int

    public init(totalMinor: Int, currency: String, quantity: Int) {
        self.totalMinor = totalMinor
        self.currency = currency
        self.quantity = quantity
    }
}

public enum WatchEstimateParser {
    /// Unwraps the `{ success, data: {...} }` envelope.
    ///
    /// Returns nil when the expert id or the total is absent — an estimate with no
    /// amount cannot be rendered honestly, and showing a placeholder number is the
    /// failure this guards against.
    public static func parse(_ data: Data) -> WatchEstimate? {
        struct Envelope: Decodable {
            struct Payload: Decodable {
                let expert_id: String?
                let total_minor: Int?
                let currency: String?
                let quantity: Int?
            }
            let data: Payload?
        }

        guard let envelope = try? JSONDecoder().decode(Envelope.self, from: data),
              let payload = envelope.data,
              let expertId = payload.expert_id, !expertId.isEmpty,
              let total = payload.total_minor else {
            return nil
        }
        return WatchEstimate(
            totalMinor: total,
            currency: payload.currency ?? "INR",
            quantity: payload.quantity ?? 30
        )
    }

    /// `30 min · ₹750`, or nil when the amount cannot be formatted.
    public static func label(_ estimate: WatchEstimate) -> String? {
        guard let amount = WatchFormatting.amountLabel(
            minor: estimate.totalMinor, currency: estimate.currency) else {
            return nil
        }
        return "\(estimate.quantity) min · \(amount)"
    }
}
