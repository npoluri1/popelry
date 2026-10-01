import Foundation

/// One bookable window, as the backend returns it.
///
/// Mirrors `apps/web/src/lib/expert-profile.ts` and the two phones. The watch
/// consumes the same contract, so a field that exists on one client and not
/// another is a contract bug, not a platform difference.
public struct WatchAvailabilitySlot: Equatable, Sendable {
    public let start: Date
    public let available: Bool

    public init(start: Date, available: Bool) {
        self.start = start
        self.available = available
    }
}

/// Parsing and glance-sized formatting for availability.
///
/// Pure and free of WatchKit so the same code compiles under Linux CI and is
/// testable without a simulator. Nothing here decides that a slot is bookable —
/// the booking endpoint still does, and still refuses a taken window. The watch
/// shows the next window; the phone does the booking.
public enum WatchAvailability {

    /// Unwraps either envelope the endpoint may use: `{ data: { slots: [...] } }`
    /// or `{ data: [...] }`. A row without a parseable start is dropped, because a
    /// window the customer cannot rely on is worse than showing fewer.
    public static func parse(_ data: Data) -> [WatchAvailabilitySlot] {
        struct Row: Decodable {
            let start: String?
            let startsAt: String?
            let available: Bool?

            enum CodingKeys: String, CodingKey {
                case start
                case startsAt = "starts_at"
                case available
            }
        }
        struct SlotsEnvelope: Decodable {
            struct Payload: Decodable { let slots: [Row]? }
            let data: Payload?
        }
        struct ArrayEnvelope: Decodable {
            let data: [Row]?
        }

        let decoder = JSONDecoder()
        let rows: [Row]
        if let envelope = try? decoder.decode(SlotsEnvelope.self, from: data) {
            rows = envelope.data?.slots ?? []
        } else if let envelope = try? decoder.decode(ArrayEnvelope.self, from: data) {
            rows = envelope.data ?? []
        } else {
            return []
        }

        let iso = ISO8601DateFormatter()
        iso.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        let isoNoFraction = ISO8601DateFormatter()
        isoNoFraction.formatOptions = [.withInternetDateTime]

        return rows.compactMap { row in
            let raw = row.start ?? row.startsAt
            guard let raw, !raw.isEmpty else { return nil }
            let date = iso.date(from: raw) ?? isoNoFraction.date(from: raw)
            guard let date else { return nil }
            return WatchAvailabilitySlot(start: date, available: row.available != false)
        }
    }

    /// The first still-open window, or nil.
    ///
    /// A window that closed more than a minute ago is not "next". The minute of
    /// grace absorbs clock skew between wrist and server.
    public static func nextSlot(
        _ slots: [WatchAvailabilitySlot],
        now: Date = Date()
    ) -> WatchAvailabilitySlot? {
        let cutoff = now.addingTimeInterval(-60)
        return slots.filter { $0.available && $0.start >= cutoff }.min { $0.start < $1.start }
    }

    /// `Thu 09:00` — a glance label, not a date the watch claims to resolve.
    ///
    /// Falls back to an empty string rather than an invented time.
    public static func label(for date: Date, timeZone: TimeZone = .current) -> String {
        let formatter = DateFormatter()
        formatter.locale = Locale(identifier: "en_US_POSIX")
        formatter.timeZone = timeZone
        formatter.dateFormat = "EEE HH:mm"
        return formatter.string(from: date)
    }

    /// The single string an expert row renders, or nil when there is no open slot.
    public static func nextSlotLabel(
        _ slots: [WatchAvailabilitySlot],
        now: Date = Date(),
        timeZone: TimeZone = .current
    ) -> String? {
        guard let slot = nextSlot(slots, now: now) else { return nil }
        return label(for: slot.start, timeZone: timeZone)
    }
}
