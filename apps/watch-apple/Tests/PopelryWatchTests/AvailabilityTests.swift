import Foundation
import Testing

@testable import PopelryWatch

/// Availability on the wrist.
///
/// The watch renders what the server sends; everything that can silently lie is
/// asserted here — an unparseable slot shown as a time, a closed window offered
/// as "next", or a window invented when none was returned.
@Suite("Watch availability")
struct AvailabilityTests {

    private func data(_ json: String) -> Data { Data(json.utf8) }

    @Test("parses the data.slots envelope")
    func parsesSlotsEnvelope() {
        let slots = WatchAvailability.parse(
            data(#"{"success":true,"data":{"slots":[{"start":"2030-01-01T09:00:00Z","available":true}]}}"#)
        )
        #expect(slots.count == 1)
        #expect(slots.first?.available == true)
    }

    @Test("parses a bare data array")
    func parsesArrayEnvelope() {
        let slots = WatchAvailability.parse(
            data(#"{"success":true,"data":[{"start":"2030-01-01T09:00:00Z"}]}"#)
        )
        #expect(slots.count == 1)
    }

    @Test("drops a row whose start cannot be parsed")
    func dropsUnparseable() {
        let slots = WatchAvailability.parse(
            data(#"{"success":true,"data":{"slots":[{"start":"not-a-date"},{"start":""}]}}"#)
        )
        #expect(slots.isEmpty)
    }

    @Test("returns nothing for an unrecognised body")
    func unknownBody() {
        #expect(WatchAvailability.parse(data(#"{"unexpected":true}"#)).isEmpty)
    }

    @Test("nextSlot ignores closed and unavailable windows")
    func nextSlotFilters() {
        let now = ISO8601DateFormatter().date(from: "2030-01-01T12:00:00Z")!
        let closed = WatchAvailabilitySlot(
            start: ISO8601DateFormatter().date(from: "2030-01-01T09:00:00Z")!, available: true)
        let unavailable = WatchAvailabilitySlot(
            start: ISO8601DateFormatter().date(from: "2030-01-01T13:00:00Z")!, available: false)
        let open = WatchAvailabilitySlot(
            start: ISO8601DateFormatter().date(from: "2030-01-01T14:00:00Z")!, available: true)

        let next = WatchAvailability.nextSlot([closed, unavailable, open], now: now)
        #expect(next?.start == open.start)
    }

    @Test("nextSlotLabel is nil when nothing is open, never a placeholder time")
    func noOpenSlot() {
        let now = Date()
        #expect(WatchAvailability.nextSlotLabel([], now: now, timeZone: TimeZone(identifier: "UTC")!) == nil)

        let closed = WatchAvailabilitySlot(start: now.addingTimeInterval(-3600), available: true)
        #expect(
            WatchAvailability.nextSlotLabel([closed], now: now, timeZone: TimeZone(identifier: "UTC")!) == nil
        )
    }

    @Test("label renders a short weekday and time")
    func labelFormat() throws {
        let date = try #require(ISO8601DateFormatter().date(from: "2030-01-03T09:00:00Z"))
        let label = WatchAvailability.label(for: date, timeZone: try #require(TimeZone(identifier: "UTC")))
        #expect(label == "Thu 09:00")
    }
}
