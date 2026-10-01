import Foundation
import Testing

@testable import PopelryWatch

/// Swift Testing suite for the watch package.
///
/// The watch renders what the server sends; everything that can silently lie —
/// a price formatted as free when it is unknown, a rating shown with no count,
/// a row decoded without an id — is asserted here.
@Suite("Watch app")
struct WatchAppTests {

    // MARK: - Price formatting

    @Test("price renders with the currency symbol and /min")
    func priceLabel() {
        #expect(WatchFormatting.priceLabel(minor: 2500, currency: "INR") == "₹25/min")
        #expect(WatchFormatting.priceLabel(minor: 50, currency: "SGD") == "S$0.50/min")
    }

    @Test("missing and zero prices render as nothing, never as free")
    func absentPrice() {
        #expect(WatchFormatting.priceLabel(minor: nil, currency: "INR") == nil)
        #expect(WatchFormatting.priceLabel(minor: 0, currency: "INR") == nil)
    }

    @Test("unknown currency renders no symbol but keeps the number")
    func unknownCurrency() {
        #expect(WatchFormatting.priceLabel(minor: 100, currency: nil) == "1/min")
    }

    // MARK: - Rating formatting

    @Test("rating renders only when someone has rated")
    func ratingLabel() {
        #expect(WatchFormatting.ratingLabel(avg: 4.9, count: 132) == "4.9★ (132)")
        #expect(WatchFormatting.ratingLabel(avg: 0, count: 0) == nil)
    }

    // MARK: - Directory parsing

    @Test("parses the success envelope into expert rows")
    func parsesEnvelope() throws {
        let json = """
        {
          "success": true,
          "data": {
            "experts": [
              {
                "expert_id": "e1",
                "name": "Aarav Menon",
                "headline": "AI systems architect",
                "score": 0.9,
                "available_now": true,
                "price_per_minute_minor": 2500,
                "currency": "INR",
                "rating_avg": 4.9,
                "rating_count": 132
              }
            ]
          }
        }
        """
        let experts = WatchAPIClient.parseDirectory(Data(json.utf8))
        #expect(experts.count == 1)
        let first = try #require(experts.first)
        #expect(first.expertId == "e1")
        #expect(first.name == "Aarav Menon")
        #expect(first.availableNow)
        #expect(first.pricePerMinuteMinor == 2500)
    }

    @Test("a row with no id is dropped, not rendered")
    func dropsIdlessRows() {
        let json = """
        {
          "success": true,
          "data": {
            "experts": [
              {"name": "No id"},
              {"expert_id": "e2", "name": "Has id"}
            ]
          }
        }
        """
        let experts = WatchAPIClient.parseDirectory(Data(json.utf8))
        #expect(experts.map(\.expertId) == ["e2"])
    }

    @Test("a body that is not the envelope parses as empty, not a crash")
    func malformedBody() {
        #expect(WatchAPIClient.parseDirectory(Data("<html>".utf8)).isEmpty)
        #expect(WatchAPIClient.parseDirectory(Data()).isEmpty)
    }

    @Test("missing optional fields fall back without failing the whole list")
    func lenientDefaults() throws {
        let json = """
        {"success": true, "data": {"experts": [{"expert_id": "e3"}]}}
        """
        let expert = try #require(WatchAPIClient.parseDirectory(Data(json.utf8)).first)
        #expect(expert.name == "Expert")
        #expect(expert.pricePerMinuteMinor == nil)
        #expect(!expert.availableNow)
    }
}
