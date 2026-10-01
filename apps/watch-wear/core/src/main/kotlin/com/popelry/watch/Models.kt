package com.popelry.watch

/**
 * One ranked expert, as the matching engine returns it.
 *
 * Mirrors `RankedExpert` in `apps/mobile-rn/src/api.ts`, `WatchExpert` in
 * `apps/watch-apple`, and the backend's expert-card view: the watch consumes the
 * same contract the phone does, so a field that exists on one client and not
 * another is a contract bug, not a platform difference. Only the fields a
 * glanceable card renders are decoded.
 */
data class WatchExpert(
    val expertId: String,
    val name: String,
    val headline: String,
    val score: Double,
    val availableNow: Boolean,
    val pricePerMinuteMinor: Int?,
    val currency: String?,
    val ratingAvg: Double,
    val ratingCount: Int,
)

/**
 * The ranked list the intake returns, plus the two flags the watch must show
 * honestly: `degraded` (order is not personalised) and `noSupply`.
 */
data class WatchMatch(
    val experts: List<WatchExpert>,
    val considered: Int,
    val noSupply: Boolean,
    val degraded: Boolean,
)
