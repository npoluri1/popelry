package com.popelry.watch

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json

/**
 * One server-resolved cost estimate.
 *
 * Mirrors `apps/web/src/lib/pricing.ts` and the phones. The watch shows the total
 * for a default duration; it computes nothing. Non-negotiable rule 1: a
 * client-computed quote can drift from the charge, and a quote that does not
 * equal the charge is worse than no quote.
 */
data class WatchEstimate(
    val totalMinor: Int,
    val currency: String,
    val quantity: Int,
)

object WatchEstimateParser {

    private val LENIENT = Json { ignoreUnknownKeys = true }

    @Serializable
    private data class Payload(
        @SerialName("expert_id") val expertId: String? = null,
        @SerialName("total_minor") val totalMinor: Int? = null,
        val currency: String? = null,
        val quantity: Int? = null,
    )

    @Serializable
    private data class Envelope(val data: Payload? = null)

    /**
     * Unwraps the `{ success, data: {...} }` envelope.
     *
     * Returns null when the expert id or the total is absent — an estimate with
     * no amount cannot be rendered honestly, and showing a placeholder number is
     * the failure this guards against.
     */
    fun parse(json: String): WatchEstimate? {
        val envelope = runCatching { LENIENT.decodeFromString<Envelope>(json) }.getOrNull() ?: return null
        val payload = envelope.data ?: return null
        val expertId = payload.expertId
        if (expertId.isNullOrEmpty()) return null
        val total = payload.totalMinor ?: return null
        return WatchEstimate(
            totalMinor = total,
            currency = payload.currency ?: "INR",
            quantity = payload.quantity ?: 30,
        )
    }

    /** `30 min · ₹750`, or null when the amount cannot be formatted. */
    fun label(estimate: WatchEstimate): String? {
        val amount = WatchFormatting.amountLabel(estimate.totalMinor, estimate.currency) ?: return null
        return "${estimate.quantity} min \u00b7 $amount"
    }
}
