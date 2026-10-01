package com.popelry.watch

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull

/** Port of `EstimateTests.swift` in `apps/watch-apple`. */
class EstimateTest {

    @Test
    fun `parses the estimate envelope`() {
        val estimate = WatchEstimateParser.parse(
            """{"success":true,"data":{"expert_id":"e1","total_minor":75000,"currency":"INR","quantity":30}}"""
        )
        assertEquals(75000, estimate?.totalMinor)
        assertEquals("INR", estimate?.currency)
        assertEquals(30, estimate?.quantity)
    }

    @Test
    fun `returns nil when the total is missing, rather than showing free`() {
        assertNull(
            WatchEstimateParser.parse("""{"success":true,"data":{"expert_id":"e1"}}""")
        )
    }

    @Test
    fun `returns nil when the expert id is missing`() {
        assertNull(
            WatchEstimateParser.parse("""{"success":true,"data":{"total_minor":100}}""")
        )
    }

    @Test
    fun `divides minor units by 100 in the label`() {
        val estimate = WatchEstimate(totalMinor = 75000, currency = "INR", quantity = 30)
        assertEquals("30 min · ₹750", WatchEstimateParser.label(estimate))
    }
}
