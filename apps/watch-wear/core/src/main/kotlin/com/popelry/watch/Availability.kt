package com.popelry.watch

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import java.time.Instant
import java.time.ZoneId
import java.time.ZonedDateTime
import java.time.format.DateTimeFormatter
import java.util.Locale

/** One bookable window, as the backend returns it. */
data class WatchAvailabilitySlot(
    val start: Instant,
    val available: Boolean,
)

/**
 * Parsing and glance-sized formatting for availability.
 *
 * Nothing here decides that a slot is bookable — the booking endpoint still
 * does, and still refuses a taken window. The watch shows the next window; the
 * phone does the booking. That is the whole point of keeping this module free of
 * Android so it can be unit-tested.
 */
object WatchAvailability {

    private val LENIENT = Json { ignoreUnknownKeys = true }

    private val LABEL_FORMAT: DateTimeFormatter =
        DateTimeFormatter.ofPattern("EEE HH:mm", Locale.US)

    @Serializable
    private data class Row(
        val start: String? = null,
        @SerialName("starts_at") val startsAt: String? = null,
        val available: Boolean? = null,
    )

    @Serializable
    private data class SlotsPayload(val slots: List<Row>? = null)

    @Serializable
    private data class SlotsEnvelope(val data: SlotsPayload? = null)

    @Serializable
    private data class ArrayEnvelope(val data: List<Row>? = null)

    /**
     * Unwraps either envelope the endpoint may use: `{ data: { slots: [...] } }`
     * or `{ data: [...] }`. A row without a parseable start is dropped, because a
     * window the customer cannot rely on is worse than showing fewer.
     */
    fun parse(json: String): List<WatchAvailabilitySlot> {
        val rows: List<Row> = run {
            val slotsEnvelope = runCatching { LENIENT.decodeFromString<SlotsEnvelope>(json) }.getOrNull()
            if (slotsEnvelope?.data != null) return@run slotsEnvelope.data.slots ?: emptyList()

            val arrayEnvelope = runCatching { LENIENT.decodeFromString<ArrayEnvelope>(json) }.getOrNull()
            if (arrayEnvelope?.data != null) return@run arrayEnvelope.data

            return emptyList()
        }

        return rows.mapNotNull { row ->
            val raw = row.start ?: row.startsAt
            if (raw.isNullOrEmpty()) return@mapNotNull null
            val start = runCatching { Instant.parse(raw) }.getOrNull() ?: return@mapNotNull null
            // Absent means available; only an explicit false marks it unavailable.
            WatchAvailabilitySlot(start = start, available = row.available != false)
        }
    }

    /**
     * The first still-open window, or null.
     *
     * A window that closed more than a minute ago is not "next". The minute of
     * grace absorbs clock skew between wrist and server.
     */
    fun nextSlot(slots: List<WatchAvailabilitySlot>, now: Instant = Instant.now()): WatchAvailabilitySlot? {
        val cutoff = now.minusSeconds(60)
        return slots
            .filter { it.available && !it.start.isBefore(cutoff) }
            .minByOrNull { it.start }
    }

    /**
     * `Thu 09:00` — a glance label, not a date the watch claims to resolve.
     *
     * Renders in the given zone, in a fixed locale so the label does not shift
     * with the device language.
     */
    fun label(date: Instant, zone: ZoneId = ZoneId.systemDefault()): String =
        ZonedDateTime.ofInstant(date, zone).format(LABEL_FORMAT)

    /** The single string an expert row renders, or null when there is no open slot. */
    fun nextSlotLabel(
        slots: List<WatchAvailabilitySlot>,
        now: Instant = Instant.now(),
        zone: ZoneId = ZoneId.systemDefault(),
    ): String? {
        val slot = nextSlot(slots, now) ?: return null
        return label(slot.start, zone)
    }
}
