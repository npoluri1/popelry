#if canImport(SwiftUI)

import SwiftUI

/// "Available now" list — the one Phase 1.5 watch surface that proves value:
/// a customer with a problem on their wrist sees who can help this minute.
///
/// Deliberately no navigation stack depth: tapping a row shows the same detail
/// inline (name, price, rating) and the phone takes over anything longer.
public struct ExpertListView: View {
    public struct ViewModel: Equatable {
        public var experts: [WatchExpert]
        public var isLoading: Bool
        public var loadFailed: Bool
        /// Next bookable window per expert id, or absent when none is open.
        /// Keyed rather than baked into `WatchExpert`, because availability is a
        /// read of its own and a stale list must not carry a stale slot with it.
        public var nextSlots: [String: String]
        /// The server-resolved cost estimate per expert id (`30 min · ₹750`), when
        /// one was returned. The watch computes no price of its own.
        public var estimates: [String: String]

        public init(
            experts: [WatchExpert] = [],
            isLoading: Bool = false,
            loadFailed: Bool = false,
            nextSlots: [String: String] = [:],
            estimates: [String: String] = [:]
        ) {
            self.experts = experts
            self.isLoading = isLoading
            self.loadFailed = loadFailed
            self.nextSlots = nextSlots
            self.estimates = estimates
        }
    }

    let state: ViewModel

    public init(state: ViewModel) {
        self.state = state
    }

    public var body: some View {
        List {
            if state.isLoading {
                ProgressView("Looking for experts…")
            } else if state.loadFailed && state.experts.isEmpty {
                Text("Couldn't reach the service. Open the phone app.")
                    .font(.footnote)
                    .foregroundStyle(.secondary)
            } else if state.experts.isEmpty {
                Text("No experts are available right now.")
                    .font(.footnote)
                    .foregroundStyle(.secondary)
            } else {
                ForEach(state.experts, id: \.expertId) { expert in
                    ExpertRow(
                        expert: expert,
                        nextSlot: state.nextSlots[expert.expertId],
                        estimate: state.estimates[expert.expertId]
                    )
                }
                if state.loadFailed {
                    Text("Showing your last known list.")
                        .font(.caption2)
                        .foregroundStyle(.secondary)
                }
            }
        }
    }
}

/// One glanceable card: name, price (or nothing), rating (or nothing).
/// AI-labelling is not needed here — this is supply, never AI advice.
struct ExpertRow: View {
    let expert: WatchExpert
    /// `Thu 09:00`, or nil when the expert has nothing open.
    let nextSlot: String?
    /// `30 min · ₹750`, or nil when the server sent no estimate.
    let estimate: String?

    var body: some View {
        VStack(alignment: .leading, spacing: 2) {
            HStack {
                Text(expert.name)
                    .font(.headline)
                    .lineLimit(1)
                if expert.availableNow {
                    Text("now")
                        .font(.caption2)
                        .bold()
                        .foregroundStyle(.green)
                }
            }
            if !expert.headline.isEmpty {
                Text(expert.headline)
                    .font(.caption2)
                    .foregroundStyle(.secondary)
                    .lineLimit(2)
            }
            if let price = WatchFormatting.priceLabel(
                minor: expert.pricePerMinuteMinor, currency: expert.currency) {
                Text(price)
                    .font(.caption)
                    .bold()
            }
            if let rating = WatchFormatting.ratingLabel(
                avg: expert.ratingAvg, count: expert.ratingCount) {
                Text(rating)
                    .font(.caption2)
                    .foregroundStyle(.secondary)
            }
            if let nextSlot {
                Text(nextSlot)
                    .font(.caption2)
                    .bold()
                    .foregroundStyle(.indigo)
            }
            if let estimate {
                Text(estimate)
                    .font(.caption2)
                    .foregroundStyle(.secondary)
            }
        }
    }
}

#Preview {
    ExpertListView(
        state: .init(
            experts: [
                WatchExpert(
                    expertId: "demo",
                    name: "Aarav Menon",
                    headline: "AI systems architect, 12 years",
                    score: 0.87,
                    availableNow: true,
                    pricePerMinuteMinor: 2500,
                    currency: "INR",
                    ratingAvg: 4.9,
                    ratingCount: 132
                )
            ]
        )
    )
}

#endif
