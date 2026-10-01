package com.popelry.watch

import java.time.Instant
import java.time.ZoneId
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull
import kotlin.test.assertTrue

/** Port of `AvailabilityTests.swift` in `apps/watch-apple`. */
class AvailabilityTest {

    @Test
    fun `parses the data slots envelope`() {
        val slots = WatchAvailability.parse(
            """{"success":true,"data":{"slots":[{"start":"2030-01-01T09:00:00Z","available":true}]}}"""
        )
        assertEquals(1, slots.size)
        assertEquals(true, slots.first().available)
    }

    @Test
    fun `parses a bare data array`() {
        val slots = WatchAvailability.parse(
            """{"success":true,"data":[{"start":"2030-01-01T09:00:00Z"}]}"""
        )
        assertEquals(1, slots.size)
    }

    @Test
    fun `drops a row whose start cannot be parsed`() {
        val slots = WatchAvailability.parse(
            """{"success":true,"data":{"slots":[{"start":"not-a-date"},{"start":""}]}}"""
        )
        assertTrue(slots.isEmpty())
    }

    @Test
    fun `returns nothing for an unrecognised body`() {
        assertTrue(WatchAvailability.parse("""{"unexpected":true}""").isEmpty())
    }

    @Test
    fun `nextSlot ignores closed and unavailable windows`() {
        val now = Instant.parse("2030-01-01T12:00:00Z")
        val closed = WatchAvailabilitySlot(Instant.parse("2030-01-01T09:00:00Z"), available = true)
        val unavailable = WatchAvailabilitySlot(Instant.parse("2030-01-01T13:00:00Z"), available = false)
        val open = WatchAvailabilitySlot(Instant.parse("2030-01-01T14:00:00Z"), available = true)

        val next = WatchAvailability.nextSlot(listOf(closed, unavailable, open), now)
        assertEquals(open.start, next?.start)
    }

    @Test
    fun `nextSlotLabel is nil when nothing is open, never a placeholder time`() {
        val now = Instant.now()
        assertNull(WatchAvailability.nextSlotLabel(emptyList(), now, ZoneId.of("UTC")))

        val closed = WatchAvailabilitySlot(now.minusSeconds(3600), available = true)
        assertNull(WatchAvailability.nextSlotLabel(listOf(closed), now, ZoneId.of("UTC")))
    }

    @Test
    fun `label renders a short weekday and time`() {
        val date = Instant.parse("2030-01-03T09:00:00Z")
        assertEquals("Thu 09:00", WatchAvailability.label(date, ZoneId.of("UTC")))
    }
}
