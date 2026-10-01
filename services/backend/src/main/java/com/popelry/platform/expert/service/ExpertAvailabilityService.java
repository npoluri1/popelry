package com.popelry.platform.expert.service;

import com.fasterxml.jackson.annotation.JsonProperty;
import com.popelry.platform.common.error.BusinessRuleException;
import com.popelry.platform.common.error.ErrorCode;
import com.popelry.platform.expert.repository.ExpertRepository;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalTime;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * When an expert can be booked, and whether they are online right now.
 *
 * <p>Two different questions, deliberately kept apart:
 *
 * <ul>
 *   <li><b>Slots</b> are the standing weekly schedule. They are what a booking engine reads to
 *       offer a time, and they are stable for weeks.
 *   <li><b>Presence</b> is a bounded claim that someone is at their desk this minute. It is what
 *       "Talk now" reads.
 * </ul>
 *
 * <p>Conflating them is the classic marketplace failure: "available now" derived from a schedule
 * that says Tuesday 10:00–18:00 rings an expert at lunch on the one day they stepped out. Presence
 * is a separate, self-expiring assertion instead — see {@link #assertPresence}.
 */
@Service
public class ExpertAvailabilityService {

  private static final Set<String> KINDS = Set.of("RECURRING_SLOT", "BLOCK", "ONE_OFF");

  /** Default and maximum windows for a presence claim. */
  private static final int DEFAULT_PRESENCE_MINUTES = 60;

  /**
   * Four hours.
   *
   * <p>A cap rather than none: a claim with no ceiling survives the app being closed, the machine
   * sleeping and the expert going on holiday, and it is the customer who arrives to find nobody.
   * Four hours is long enough for a working session and short enough that forgetting to clear it
   * costs one afternoon rather than a month of bookings.
   */
  private static final int MAX_PRESENCE_MINUTES = 240;

  private final ExpertRepository experts;
  private final ExpertProfileService profiles;

  public ExpertAvailabilityService(ExpertRepository experts, ExpertProfileService profiles) {
    this.experts = experts;
    this.profiles = profiles;
  }

  // --------------------------------------------------------------------- slots

  public List<Accessibility> slots(UUID userId) {
    ExpertRepository.ExpertRow expert = profiles.requireExpert(userId);
    return experts.availability(expert.id()).stream()
        .map(ExpertAvailabilityService::toView)
        .toList();
  }

  /**
   * A published expert's slots, for a customer deciding whether to book.
   *
   * <p>Unpublished experts are not found rather than forbidden, the same as their profile. The
   * schedule of someone who has not chosen to be listed is not public information.
   */
  public List<Accessibility> publicSlots(UUID expertId) {
    ExpertRepository.ExpertRow expert =
        experts
            .findById(expertId)
            .filter(ExpertRepository.ExpertRow::published)
            .filter(row -> "ACTIVE".equals(row.status()))
            .orElseThrow(
                () ->
                    new BusinessRuleException(
                        ErrorCode.NOT_FOUND, "No such expert", Map.of("expert_id", expertId)));
    return experts.availability(expert.id()).stream()
        .map(ExpertAvailabilityService::toView)
        .toList();
  }

  /**
   * Whether the expert has an active window covering {@code when}.
   *
   * <p>A booking engine may not place a scheduled consultation outside the hours the expert
   * offered. The comparison is made in Java rather than SQL because each row carries its own
   * timezone, so the day-of-week and time-of-day checks have to happen in that zone — the kind of
   * expression that is opaque as a query and checked by the compiler as code.
   *
   * <p>An explicit {@code BLOCK} wins over any covering slot: an expert who blocked the hour said
   * no more recently than their standing weekly schedule said yes. A BLOCK or ONE_OFF that carries
   * a weekday is still constrained by it; a recurring slot must carry one.
   */
  public boolean isBookableAt(UUID expertId, Instant when) {
    if (when == null) {
      return false;
    }
    List<ExpertRepository.AvailabilityRow> rows = experts.availability(expertId);

    for (ExpertRepository.AvailabilityRow row : rows) {
      if ("BLOCK".equals(row.kind()) && covers(row, when)) {
        return false;
      }
    }
    for (ExpertRepository.AvailabilityRow row : rows) {
      if (!"BLOCK".equals(row.kind()) && covers(row, when)) {
        return true;
      }
    }
    return false;
  }

  private static boolean covers(ExpertRepository.AvailabilityRow row, Instant when) {
    if (row.startTime() == null
        || row.endTime() == null
        || row.timezone() == null
        || row.timezone().isBlank()) {
      return false;
    }
    java.time.ZoneId zone;
    try {
      zone = java.time.ZoneId.of(row.timezone());
    } catch (java.time.DateTimeException unknownZone) {
      // A stored zone the JVM no longer recognises cannot authorise a booking.
      return false;
    }

    java.time.ZonedDateTime local = when.atZone(zone);
    LocalDate date = local.toLocalDate();
    if (row.validFrom() != null && date.isBefore(row.validFrom())) {
      return false;
    }
    if (row.validTo() != null && date.isAfter(row.validTo())) {
      return false;
    }

    LocalTime time = local.toLocalTime();
    // Half-open [start, end): a slot ending at 13:00 does not include 13:00.
    if (time.isBefore(row.startTime()) || !time.isBefore(row.endTime())) {
      return false;
    }

    if (row.dayOfWeek() != null) {
      int dayOfWeek = local.getDayOfWeek().getValue() % 7; // Mon=1..Sun=7 → Sun=0
      return row.dayOfWeek() == dayOfWeek;
    }
    // A recurring slot without a weekday cannot be matched to a day, so it never authorises one.
    return !"RECURRING_SLOT".equals(row.kind());
  }

  /**
   * Adds a slot or a block.
   *
   * <p>A recurring slot needs a weekday and both times; a one-off needs a date range. Validating
   * that here means the database constraint is a second line of defence rather than the only one,
   * and the error the expert sees names the field instead of a constraint name.
   */
  @Transactional
  public Accessibility addSlot(
      UUID userId,
      String kind,
      Short dayOfWeek,
      LocalTime startTime,
      LocalTime endTime,
      String timezone,
      LocalDate validFrom,
      LocalDate validTo) {
    ExpertRepository.ExpertRow expert = profiles.requireExpert(userId);

    String normalisedKind =
        kind == null ? "RECURRING_SLOT" : kind.trim().toUpperCase(java.util.Locale.ROOT);
    if (!KINDS.contains(normalisedKind)) {
      throw new BusinessRuleException(
          ErrorCode.VALIDATION_ERROR,
          "Slot kind must be one of " + KINDS,
          Map.of("kind", normalisedKind));
    }
    if (startTime == null || endTime == null) {
      throw new BusinessRuleException(
          ErrorCode.VALIDATION_ERROR, "A slot needs a start and an end");
    }
    if (!endTime.isAfter(startTime)) {
      throw new BusinessRuleException(
          ErrorCode.VALIDATION_ERROR,
          "The end of a slot must be after its start",
          Map.of("start_time", startTime.toString(), "end_time", endTime.toString()));
    }
    // An eight-hour "slot" is not a slot, it is a working day, and offering it means the booking
    // engine can place a consultation that ends after the expert has gone home.
    if (Duration.between(startTime, endTime).toHours() > 8) {
      throw new BusinessRuleException(
          ErrorCode.VALIDATION_ERROR, "A slot cannot be longer than 8 hours");
    }
    if ("RECURRING_SLOT".equals(normalisedKind)) {
      if (dayOfWeek == null || dayOfWeek < 0 || dayOfWeek > 6) {
        throw new BusinessRuleException(
            ErrorCode.VALIDATION_ERROR, "A recurring slot needs a weekday from 0 (Sunday) to 6");
      }
    } else if (validFrom == null) {
      throw new BusinessRuleException(
          ErrorCode.VALIDATION_ERROR, "A " + normalisedKind + " needs a start date");
    }
    if (validFrom != null && validTo != null && validTo.isBefore(validFrom)) {
      throw new BusinessRuleException(
          ErrorCode.VALIDATION_ERROR, "The end date cannot be before the start date");
    }

    String zone = timezone == null || timezone.isBlank() ? "UTC" : timezone.trim();
    try {
      java.time.ZoneId.of(zone);
    } catch (java.time.DateTimeException e) {
      throw new BusinessRuleException(
          ErrorCode.VALIDATION_ERROR, zone + " is not a known time zone", Map.of("timezone", zone));
    }

    UUID id =
        experts.insertAvailability(
            expert.id(), normalisedKind, dayOfWeek, startTime, endTime, zone, validFrom, validTo);
    return new Accessibility(
        id, normalisedKind, dayOfWeek, startTime, endTime, zone, validFrom, validTo, true);
  }

  /**
   * Withdraws a slot.
   *
   * <p>Soft delete. A consultation already booked against this slot has to remain explicable
   * afterwards — "the slot was removed on the 12th" is an answer, and a missing row is not.
   */
  @Transactional
  public void removeSlot(UUID userId, UUID slotId) {
    ExpertRepository.ExpertRow expert = profiles.requireExpert(userId);
    if (!experts.deactivateAvailability(expert.id(), slotId)) {
      throw new BusinessRuleException(
          ErrorCode.NOT_FOUND, "No such slot", Map.of("slot_id", slotId));
    }
  }

  // ------------------------------------------------------------------ presence

  /**
   * Claims availability for the next {@code minutes}.
   *
   * <p>Gated on being published. An expert who has not published is not discoverable, so a presence
   * claim from one would set a flag that no query can ever find — the expert believes customers can
   * see them and none can.
   *
   * <p>The claim is a window, not a toggle. Toggling requires the expert to come back and switch it
   * off, which they forget; a window expires on its own, which fails in the direction that costs us
   * a booking rather than the direction that costs a customer trust.
   */
  @Transactional
  public Presence assertPresence(UUID userId, Integer minutes) {
    ExpertRepository.ExpertRow expert = profiles.requireExpert(userId);

    if (!expert.published()) {
      throw new BusinessRuleException(
          ErrorCode.VALIDATION_ERROR,
          "Publish your profile before going available — you are not discoverable until you do",
          Map.of("missing", profiles.missingForPublication(expert)));
    }
    if (!"VERIFIED".equals(expert.verificationStatus())) {
      throw new BusinessRuleException(
          ErrorCode.EXPERT_NOT_VERIFIED, "Only verified experts can accept live requests");
    }

    int window = minutes == null ? DEFAULT_PRESENCE_MINUTES : minutes;
    if (window < 15 || window > MAX_PRESENCE_MINUTES) {
      throw new BusinessRuleException(
          ErrorCode.VALIDATION_ERROR,
          "Availability lasts between 15 and " + MAX_PRESENCE_MINUTES + " minutes",
          Map.of("minutes", window));
    }

    Instant until = Instant.now().plus(Duration.ofMinutes(window));
    experts.setPresence(expert.id(), true, until);
    return new Presence(true, until);
  }

  /** Stops accepting live requests immediately. */
  @Transactional
  public Presence clearPresence(UUID userId) {
    ExpertRepository.ExpertRow expert = profiles.requireExpert(userId);
    experts.setPresence(expert.id(), false, null);
    return new Presence(false, null);
  }

  /**
   * Clears expired claims.
   *
   * <p>Called on a schedule and safe to call at any time — it is a single conditional UPDATE, so
   * running it twice is free. The read path does not depend on it having run (search re-checks the
   * expiry), which is what makes the sweep a tidiness job rather than a correctness dependency.
   *
   * @return how many experts were taken offline
   */
  @Transactional
  public int sweepExpiredPresence() {
    return experts.sweepExpiredPresence();
  }

  // -------------------------------------------------------------------- views

  private static Accessibility toView(ExpertRepository.AvailabilityRow row) {
    return new Accessibility(
        row.id(),
        row.kind(),
        row.dayOfWeek(),
        row.startTime(),
        row.endTime(),
        row.timezone(),
        row.validFrom(),
        row.validTo(),
        row.active());
  }

  public record Accessibility(
      @JsonProperty("id") UUID id,
      @JsonProperty("kind") String kind,
      @JsonProperty("day_of_week") Short dayOfWeek,
      @JsonProperty("start_time") LocalTime startTime,
      @JsonProperty("end_time") LocalTime endTime,
      @JsonProperty("timezone") String timezone,
      @JsonProperty("valid_from") LocalDate validFrom,
      @JsonProperty("valid_to") LocalDate validTo,
      @JsonProperty("is_active") boolean active) {}

  public record Presence(
      @JsonProperty("available_now") boolean availableNow,
      @JsonProperty("available_until") Instant availableUntil) {}
}
