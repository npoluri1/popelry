package com.popelry.watch

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import java.net.URI
import java.net.http.HttpClient
import java.net.http.HttpRequest
import java.net.http.HttpResponse

/**
 * Minimal read client for the watch.
 *
 * The watch never talks to the AI platform directly — it calls the backend, the
 * same rule the phone clients follow. The directory read is wired; intake from
 * the wrist lands with voice capture and is modelled by [WatchMatch].
 */
class WatchApiClient(
    private val baseUrl: String,
    private val http: HttpClient = HttpClient.newHttpClient(),
) {

    /** `GET /v1/experts?country_code=…&available_now=true&limit=…` */
    fun fetchAvailableExperts(countryCode: String, limit: Int = 10): List<WatchExpert> {
        val body = get("$baseUrl/v1/experts?country_code=$countryCode&available_now=true&limit=$limit")
            ?: return emptyList()
        return parseDirectory(body)
    }

    /** `GET /v1/experts/{id}/availability` — the read side of slot enforcement. */
    fun fetchAvailability(expertId: String): List<WatchAvailabilitySlot> {
        val body = get("$baseUrl/v1/experts/$expertId/availability") ?: return emptyList()
        return WatchAvailability.parse(body)
    }

    /**
     * `GET /v1/pricing/estimate?expert_id=…&minutes=…`
     *
     * Returns null when the server has no estimate for the expert — a profile
     * with no published rate is a real state, not an error.
     */
    fun fetchEstimate(expertId: String, minutes: Int = 30): WatchEstimate? {
        val body = get("$baseUrl/v1/pricing/estimate?expert_id=$expertId&minutes=$minutes") ?: return null
        return WatchEstimateParser.parse(body)
    }

    private fun get(url: String): String? = runCatching {
        val request = HttpRequest.newBuilder(URI.create(url))
            .header("accept", "application/json")
            .GET()
            .build()
        val response = http.send(request, HttpResponse.BodyHandlers.ofString())
        if (response.statusCode() in 200..299) response.body() else null
    }.getOrNull()

    companion object {

        private val LENIENT = Json { ignoreUnknownKeys = true }

        @Serializable
        private data class DirectoryRow(
            @SerialName("expert_id") val expertId: String? = null,
            val name: String? = null,
            val headline: String? = null,
            val score: Double? = null,
            @SerialName("available_now") val availableNow: Boolean? = null,
            @SerialName("price_per_minute_minor") val pricePerMinuteMinor: Int? = null,
            val currency: String? = null,
            @SerialName("rating_avg") val ratingAvg: Double? = null,
            @SerialName("rating_count") val ratingCount: Int? = null,
        )

        @Serializable
        private data class DirectoryPayload(val experts: List<DirectoryRow>? = null)

        @Serializable
        private data class DirectoryEnvelope(val data: DirectoryPayload? = null)

        /**
         * Unwraps the `{ success, data: { experts: [...] } }` envelope and decodes
         * each card leniently: a row missing its id is dropped, not rendered.
         */
        fun parseDirectory(json: String): List<WatchExpert> {
            val envelope = runCatching { LENIENT.decodeFromString<DirectoryEnvelope>(json) }.getOrNull()
                ?: return emptyList()
            val rows = envelope.data?.experts ?: return emptyList()

            return rows.mapNotNull { row ->
                val id = row.expertId
                if (id.isNullOrEmpty()) return@mapNotNull null
                WatchExpert(
                    expertId = id,
                    name = row.name ?: "Expert",
                    headline = row.headline ?: "",
                    score = row.score ?: 0.0,
                    availableNow = row.availableNow ?: false,
                    pricePerMinuteMinor = row.pricePerMinuteMinor,
                    currency = row.currency,
                    ratingAvg = row.ratingAvg ?: 0.0,
                    ratingCount = row.ratingCount ?: 0,
                )
            }
        }
    }
}
