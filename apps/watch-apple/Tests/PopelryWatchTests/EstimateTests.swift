import Foundation
import Testing

@testable import PopelryWatch

/// The cost estimate on the wrist (E1).
///
/// The watch shows a total the server resolved; it computes nothing. The failures
/// worth pinning are an estimate shown when the server sent none, and minor units
/// rendered as major (₹75,000 for a ₹750 rate).
@Suite("Watch estimate")
struct EstimateTests {

    private func data(_ json: String) -> Data { Data(json.utf8) }

    @Test("parses the estimate envelope")
    func parsesEnvelope() {
        let estimate = WatchEstimateParser.parse(
            data(#"{"success":true,"data":{"expert_id":"e1","total_minor":75000,"currency":"INR","quantity":30}}"#)
        )
        #expect(estimate?.totalMinor == 75000)
        #expect(estimate?.currency == "INR")
        #expect(estimate?.quantity == 30)
    }

    @Test("returns nil when the total is missing, rather than showing free")
    func missingTotal() {
        #expect(
            WatchEstimateParser.parse(data(#"{"success":true,"data":{"expert_id":"e1"}}"#)) == nil
        )
    }

    @Test("returns nil when the expert id is missing")
    func missingId() {
        #expect(
            WatchEstimateParser.parse(data(#"{"success":true,"data":{"total_minor":100}}"#)) == nil
        )
    }

    @Test("divides minor units by 100 in the label")
    func labelAmount() {
        let estimate = WatchEstimate(totalMinor: 75000, currency: "INR", quantity: 30)
        #expect(WatchEstimateParser.label(estimate) == "30 min · ₹750")
    }

    @Test("amountLabel renders a total, not a rate")
    func amountLabel() {
        #expect(WatchFormatting.amountLabel(minor: 75000, currency: "INR") == "₹750")
        #expect(WatchFormatting.amountLabel(minor: 50, currency: "SGD") == "S$0.50")
    }
}
