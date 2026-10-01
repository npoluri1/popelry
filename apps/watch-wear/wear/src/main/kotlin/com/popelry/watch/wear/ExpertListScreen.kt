package com.popelry.watch.wear

import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.wear.compose.foundation.lazy.ScalingLazyColumn
import androidx.wear.compose.foundation.lazy.items
import androidx.wear.compose.material.Chip
import androidx.wear.compose.material.MaterialTheme
import androidx.wear.compose.material.Text
import com.popelry.watch.WatchExpert
import com.popelry.watch.WatchFormatting

/**
 * The state the list renders. Mirrors `ExpertListView.ViewModel` in
 * `apps/watch-apple` so the two clients stay in step.
 */
data class ExpertListState(
    val experts: List<WatchExpert> = emptyList(),
    val isLoading: Boolean = false,
    val loadFailed: Boolean = false,
    /** Next bookable window per expert id, or absent when none is open. */
    val nextSlots: Map<String, String> = emptyMap(),
    /** Server-resolved cost estimate per expert id (`30 min · ₹750`), when sent. */
    val estimates: Map<String, String> = emptyMap(),
)

/**
 * "Available now" list — the one Phase 1.5 watch surface that proves value: a
 * customer with a problem on their wrist sees who can help this minute.
 *
 * It renders what the server sent, in the server's order, and computes no price
 * of its own (rule 1: the charge is server-authoritative).
 */
@Composable
fun ExpertListScreen(state: ExpertListState, modifier: Modifier = Modifier) {
    ScalingLazyColumn(modifier = modifier.fillMaxSize()) {
        when {
            state.isLoading -> item { Text("Looking for experts…") }
            state.loadFailed && state.experts.isEmpty() ->
                item { Text("Couldn't reach the service. Open the phone app.") }
            state.experts.isEmpty() -> item { Text("No experts are available right now.") }
            else -> {
                items(state.experts, key = { it.expertId }) { expert ->
                    ExpertRow(
                        expert = expert,
                        nextSlot = state.nextSlots[expert.expertId],
                        estimate = state.estimates[expert.expertId],
                    )
                }
                if (state.loadFailed) {
                    item { Text("Showing your last known list.") }
                }
            }
        }
    }
}

/** One glanceable card: name, price (or nothing), rating (or nothing). */
@Composable
private fun ExpertRow(expert: WatchExpert, nextSlot: String?, estimate: String?) {
    val price = WatchFormatting.priceLabel(expert.pricePerMinuteMinor, expert.currency)
    val rating = WatchFormatting.ratingLabel(expert.ratingAvg, expert.ratingCount)

    Chip(
        onClick = { /* The phone takes over anything longer than a glance. */ },
        label = {
            val name = if (expert.availableNow) "${expert.name} · now" else expert.name
            Text(name)
        },
        secondaryLabel = {
            Column {
                if (expert.headline.isNotEmpty()) Text(expert.headline)
                price?.let { Text(it) }
                rating?.let { Text(it) }
                nextSlot?.let { Text(it) }
                estimate?.let { Text(it) }
            }
        },
    )
}

/** A preview state matching `ExpertListView`'s `#Preview` in the Apple package. */
internal fun previewState(): ExpertListState = ExpertListState(
    experts = listOf(
        WatchExpert(
            expertId = "demo",
            name = "Aarav Menon",
            headline = "AI systems architect, 12 years",
            score = 0.87,
            availableNow = true,
            pricePerMinuteMinor = 2500,
            currency = "INR",
            ratingAvg = 4.9,
            ratingCount = 132,
        ),
    ),
)
