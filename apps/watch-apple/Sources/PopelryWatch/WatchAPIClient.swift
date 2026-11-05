import Foundation

// On Apple platforms URLSession lives in Foundation; on Linux it moved to
// FoundationNetworking. Without this the module fails to build in CI and
// the package stops being unit-testable off a Mac.
#if canImport(FoundationNetworking)
import FoundationNetworking
#endif

/// Minimal intake client for the watch.
///
/// The watch never talks to the AI platform directly — it calls the backend,
/// the same rule the phone clients follow. One endpoint is wired for Phase 1.5:
/// the expert directory read. Intake from the wrist lands with voice capture,
/// and its contract is already modelled by `WatchMatch` above.
public struct WatchAPIClient: Sendable {
    /// e.g. `http://localhost:8080` in dev. Never a checked-in default that
    /// points at a shared environment.
    public let baseURL: URL
    public let session: URLSession

    public init(baseURL: URL, session: URLSession = .shared) {
        self.baseURL = baseURL
        self.session = session
    }

    /// `GET /v1/experts?country_code=…&available_now=true&limit=…`
    ///
    /// Returns `nil` when the backend is unreachable or the body does not
    /// decode. The caller falls back to its last-known list rather than
    /// showing an empty wrist.
    public func fetchAvailableExperts(countryCode: String, limit: Int = 10) async throws -> [WatchExpert] {
        var components = URLComponents(url: baseURL.appendingPathComponent("v1/experts"), resolvingAgainstBaseURL: false)!
        components.queryItems = [
            URLQueryItem(name: "country_code", value: countryCode),
            URLQueryItem(name: "available_now", value: "true"),
            URLQueryItem(name: "limit", value: String(limit)),
        ]

        var request = URLRequest(url: components.url!)
        request.setValue("application/json", forHTTPHeaderField: "accept")

        let (data, response) = try await session.data(for: request)
        guard let http = response as? HTTPURLResponse, (200..<300).contains(http.statusCode) else {
            throw WatchAPIError.badStatus
        }
        return Self.parseDirectory(data)
    }

    /// `GET /v1/experts/{id}/availability`
    ///
    /// The read side of Stage 5's slot enforcement: the server refuses a
    /// scheduled booking outside an expert's windows, and this is how the wrist
    /// shows the next one before the phone books it.
    public func fetchAvailability(expertId: String) async throws -> [WatchAvailabilitySlot] {
        let url = baseURL
            .appendingPathComponent("v1")
            .appendingPathComponent("experts")
            .appendingPathComponent(expertId)
            .appendingPathComponent("availability")

        var request = URLRequest(url: url)
        request.setValue("application/json", forHTTPHeaderField: "accept")

        let (data, response) = try await session.data(for: request)
        guard let http = response as? HTTPURLResponse, (200..<300).contains(http.statusCode) else {
            throw WatchAPIError.badStatus
        }
        return WatchAvailability.parse(data)
    }

    /// `GET /v1/pricing/estimate?expert_id=…&minutes=…`
    ///
    /// The cost-estimator read (E1). Returns nil when the server has no estimate for
    /// the expert — a profile with no published rate is a real state, not an error.
    public func fetchEstimate(expertId: String, minutes: Int = 30) async throws -> WatchEstimate? {
        var components = URLComponents(
            url: baseURL.appendingPathComponent("v1/pricing/estimate"),
            resolvingAgainstBaseURL: false
        )!
        components.queryItems = [
            URLQueryItem(name: "expert_id", value: expertId),
            URLQueryItem(name: "minutes", value: String(minutes)),
        ]

        var request = URLRequest(url: components.url!)
        request.setValue("application/json", forHTTPHeaderField: "accept")

        let (data, response) = try await session.data(for: request)
        guard let http = response as? HTTPURLResponse, (200..<300).contains(http.statusCode) else {
            throw WatchAPIError.badStatus
        }
        return WatchEstimateParser.parse(data)
    }

    /// `POST /v1/privacy/export`
    ///
    /// Requests a data export. The watch simply triggers the request and
    /// notifies the user that the export is being processed on the server.
    public func requestDataExport(userId: String) async throws -> Bool {
        let url = baseURL.appendingPathComponent("v1/privacy/export")
        
        var request = URLRequest(url: url)
        request.httpMethod = "POST"
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.setValue(userId, forHTTPHeaderField: "x-user-id")
        request.httpBody = try? JSONEncoder().encode([String: String]())

        let (_, response) = try await session.data(for: request)
        guard let http = response as? HTTPURLResponse, (200..<300).contains(http.statusCode) else {
            return false
        }
        return true
    }

    /// `POST /v1/privacy/erase`
    ///
    /// Triggers the account erasure process.
    public func requestAccountErasure(userId: String, reason: String) async throws -> Bool {
        let url = baseURL.appendingPathComponent("v1/privacy/erase")
        
        var request = URLRequest(url: url)
        request.httpMethod = "POST"
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.setValue(userId, forHTTPHeaderField: "x-user-id")
        request.httpBody = try? JSONEncoder().encode(["reason": reason])

        let (_, response) = try await session.data(for: request)
        guard let http = response as? HTTPURLResponse, (200..<300).contains(http.statusCode) else {
            return false
        }
        return true
    }

    public enum WatchAPIError: Error, Equatable {
        case badStatus
        case emptyEnvelope
    }

    // MARK: - Parsing (pure, exported for tests)

    /// Unwraps the `{ success, data: { experts: [...] } }` envelope and decodes
    /// each card leniently: a row missing its id is dropped, not rendered.
    public static func parseDirectory(_ data: Data) -> [WatchExpert] {
        struct Envelope: Decodable {
            struct Payload: Decodable {
                let experts: [Row]
            }
            struct Row: Decodable {
                let expert_id: String?
                let name: String?
                let headline: String?
                let score: Double?
                let available_now: Bool?
                let price_per_minute_minor: Int?
                let currency: String?
                let rating_avg: Double?
                let rating_count: Int?
            }
            let data: Payload?
        }

        guard let envelope = try? JSONDecoder().decode(Envelope.self, from: data),
              let payload = envelope.data else {
            return []
        }

        return payload.experts.compactMap { row in
            guard let id = row.expert_id, !id.isEmpty else { return nil }
            return WatchExpert(
                expertId: id,
                name: row.name ?? "Expert",
                headline: row.headline ?? "",
                score: row.score ?? 0,
                availableNow: row.available_now ?? false,
                pricePerMinuteMinor: row.price_per_minute_minor,
                currency: row.currency,
                ratingAvg: row.rating_avg ?? 0,
                ratingCount: row.rating_count ?? 0
            )
        }
    }
}
