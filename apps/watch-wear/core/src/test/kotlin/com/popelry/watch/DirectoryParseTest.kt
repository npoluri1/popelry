package com.popelry.watch

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull
import kotlin.test.assertTrue

/** Port of the directory assertions in `apps/watch-apple`'s `WatchAppTests`. */
class DirectoryParseTest {

    @Test
    fun `parses the success envelope into expert rows`() {
        val json = """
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
        """.trimIndent()

        val experts = WatchApiClient.parseDirectory(json)
        assertEquals(1, experts.size)
        val first = experts.first()
        assertEquals("e1", first.expertId)
        assertEquals("Aarav Menon", first.name)
        assertTrue(first.availableNow)
        assertEquals(2500, first.pricePerMinuteMinor)
    }

    @Test
    fun `a row with no id is dropped, not rendered`() {
        val json = """
            {
              "success": true,
              "data": {
                "experts": [
                  {"name": "No id"},
                  {"expert_id": "e2", "name": "Has id"}
                ]
              }
            }
        """.trimIndent()

        assertEquals(listOf("e2"), WatchApiClient.parseDirectory(json).map { it.expertId })
    }

    @Test
    fun `a body that is not the envelope parses as empty, not a crash`() {
        assertTrue(WatchApiClient.parseDirectory("<html>").isEmpty())
        assertTrue(WatchApiClient.parseDirectory("").isEmpty())
    }

    @Test
    fun `missing optional fields fall back without failing the whole list`() {
        val json = """{"success": true, "data": {"experts": [{"expert_id": "e3"}]}}"""
        val expert = WatchApiClient.parseDirectory(json).first()
        assertEquals("Expert", expert.name)
        assertNull(expert.pricePerMinuteMinor)
        assertEquals(false, expert.availableNow)
    }
}
