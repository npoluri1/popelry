package com.popelry.watch

import java.util.Locale
import kotlin.math.floor

/**
 * Display formatting for glance-sized surfaces.
 *
 * Money lives here rather than in the view so a formatting change cannot desync
 * between the complication and the list. Every number is formatted with a fixed
 * locale (`Locale.US`): the server sends a number, and the watch must not
 * re-render it under a device locale that swaps `.` for `,`, because `₹7,50` is
 * not a price the customer agreed to.
 */
object WatchFormatting {

    /**
     * `2500, "INR"` -> `"₹25/min"`. Returns null when there is no price, because
     * "free" and "unknown" must render differently.
     */
    fun priceLabel(minor: Int?, currency: String?): String? {
        if (minor == null || minor <= 0) return null
        return "${currencySymbol(currency)}${major(minor)}/min"
    }

    /**
     * A plain amount with no per-minute suffix: `75000, "INR"` -> `"₹750"`.
     * Used by the cost estimate, where the figure is a total, not a rate.
     */
    fun amountLabel(minor: Int?, currency: String?): String? {
        if (minor == null || minor < 0) return null
        val number = major(minor)
        val symbol = currencySymbol(currency)
        return if (symbol.isEmpty()) number else "$symbol$number"
    }

    fun currencySymbol(code: String?): String = when (code) {
        "INR" -> "₹"
        "SGD" -> "S$"
        else -> ""
    }

    /**
     * Stars render as text on the watch; a half star is not legible at this size.
     * A rating with no count is not a rating, so it renders as nothing.
     */
    fun ratingLabel(avg: Double, count: Int): String? {
        if (count <= 0) return null
        return String.format(Locale.US, "%.1f\u2605 (%d)", avg, count)
    }

    /** Minor units to major, with no symbol and no thousands separator. */
    private fun major(minor: Int): String {
        val major = minor / 100.0
        return if (major == floor(major)) {
            String.format(Locale.US, "%.0f", major)
        } else {
            String.format(Locale.US, "%.2f", major)
        }
    }
}
