package com.popelry.watch

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull

/** Port of the price/rating/amount assertions in `apps/watch-apple`. */
class WatchFormattingTest {

    @Test
    fun `price renders with the currency symbol and per minute`() {
        assertEquals("₹25/min", WatchFormatting.priceLabel(2500, "INR"))
        assertEquals("S$0.50/min", WatchFormatting.priceLabel(50, "SGD"))
    }

    @Test
    fun `missing and zero prices render as nothing, never as free`() {
        assertNull(WatchFormatting.priceLabel(null, "INR"))
        assertNull(WatchFormatting.priceLabel(0, "INR"))
    }

    @Test
    fun `unknown currency renders no symbol but keeps the number`() {
        assertEquals("1/min", WatchFormatting.priceLabel(100, null))
        assertEquals("1/min", WatchFormatting.priceLabel(100, "USD"))
    }

    @Test
    fun `rating renders only when someone has rated`() {
        assertEquals("4.9★ (132)", WatchFormatting.ratingLabel(4.9, 132))
        assertNull(WatchFormatting.ratingLabel(0.0, 0))
    }

    @Test
    fun `amountLabel renders a total, not a rate`() {
        assertEquals("₹750", WatchFormatting.amountLabel(75000, "INR"))
        assertEquals("S$0.50", WatchFormatting.amountLabel(50, "SGD"))
    }
}
