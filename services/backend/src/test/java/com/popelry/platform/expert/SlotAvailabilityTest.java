package com.popelry.platform.expert;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import com.popelry.platform.expert.repository.ExpertRepository;
import com.popelry.platform.expert.service.ExpertAvailabilityService;
import java.time.LocalDate;
import java.time.LocalTime;
import java.time.ZoneId;
import java.time.ZonedDateTime;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/**
 * The coverage rule behind slot-conflict enforcement (Stage 5, open item #5).
 *
 * <p>Worth testing without a database because the failure is a *booking for a time the expert never
 * offered* — accepted quietly, discovered as a no-show. The timezone handling in particular is the
 * part that looks right and is not: a slot in {@code Asia/Kolkata} examined with a UTC clock is
 * five and a half hours off, and a test that never crosses a zone boundary would pass anyway.
 */
class SlotAvailabilityTest {

  private static final UUID EXPERT = UUID.randomUUID();
  private static final ZoneId KOLKATA = ZoneId.of("Asia/Kolkata");

  /** Thursday, so a zone-independent weekday is available from the instance itself. */
  private static final ZonedDateTime TEN_AM_IST =
      ZonedDateTime.of(LocalDate.of(2026, 10, 1), LocalTime.of(10, 0), KOLKATA);

  private static ExpertAvailabilityService serviceWith(ExpertRepository.AvailabilityRow... rows) {
    ExpertRepository experts = mock(ExpertRepository.class);
    when(experts.availability(EXPERT)).thenReturn(List.of(rows));
    // profiles is unused by the coverage check; null keeps the test free of the profile service.
    return new ExpertAvailabilityService(experts, null);
  }

  private static short weekdayOf(ZonedDateTime when) {
    return (short) (when.getDayOfWeek().getValue() % 7);
  }

  private static ExpertRepository.AvailabilityRow slot(
      String kind, Short day, LocalTime start, LocalTime end, String zone) {
    return new ExpertRepository.AvailabilityRow(
        UUID.randomUUID(), kind, day, start, end, zone, null, null, true);
  }

  @Test
  @DisplayName("a time inside a recurring slot is bookable")
  void insideRecurringSlot() {
    ExpertAvailabilityService availability =
        serviceWith(
            slot(
                "RECURRING_SLOT",
                weekdayOf(TEN_AM_IST),
                LocalTime.of(9, 0),
                LocalTime.of(13, 0),
                "Asia/Kolkata"));
    assertThat(availability.isBookableAt(EXPERT, TEN_AM_IST.toInstant())).isTrue();
  }

  @Test
  @DisplayName("a time outside the slot's hours is not bookable")
  void outsideHours() {
    ExpertAvailabilityService availability =
        serviceWith(
            slot(
                "RECURRING_SLOT",
                weekdayOf(TEN_AM_IST),
                LocalTime.of(9, 0),
                LocalTime.of(13, 0),
                "Asia/Kolkata"));
    ZonedDateTime afterHours = TEN_AM_IST.withHour(14);
    assertThat(availability.isBookableAt(EXPERT, afterHours.toInstant())).isFalse();
  }

  @Test
  @DisplayName("the slot's end is exclusive")
  void endIsExclusive() {
    ExpertAvailabilityService availability =
        serviceWith(
            slot(
                "RECURRING_SLOT",
                weekdayOf(TEN_AM_IST),
                LocalTime.of(9, 0),
                LocalTime.of(13, 0),
                "Asia/Kolkata"));
    assertThat(availability.isBookableAt(EXPERT, TEN_AM_IST.withHour(13).toInstant())).isFalse();
  }

  @Test
  @DisplayName("a time on the wrong weekday is not bookable")
  void wrongWeekday() {
    ExpertAvailabilityService availability =
        serviceWith(
            slot(
                "RECURRING_SLOT",
                weekdayOf(TEN_AM_IST),
                LocalTime.of(9, 0),
                LocalTime.of(13, 0),
                "Asia/Kolkata"));
    ZonedDateTime nextDay = TEN_AM_IST.plusDays(1);
    assertThat(availability.isBookableAt(EXPERT, nextDay.toInstant())).isFalse();
  }

  @Test
  @DisplayName("the comparison happens in the slot's timezone, not the server's")
  void timezoneIsRespected() {
    // 09:00–13:00 Asia/Kolkata is 03:30–07:30 UTC. A slot written for an Indian expert must not
    // authorise a 10:00 UTC booking, which is 15:30 in Kolkata.
    ExpertAvailabilityService availability =
        serviceWith(
            slot(
                "RECURRING_SLOT",
                weekdayOf(TEN_AM_IST),
                LocalTime.of(9, 0),
                LocalTime.of(13, 0),
                "Asia/Kolkata"));
    // 10:00 UTC is 15:30 Asia/Kolkata — outside 09:00–13:00. Note this is a *different instant*
    // from TEN_AM_IST; `withZoneSameInstant` would have kept the same instant and tested nothing.
    ZonedDateTime tenAmUtc =
        ZonedDateTime.of(TEN_AM_IST.toLocalDate(), LocalTime.of(10, 0), ZoneId.of("UTC"));
    assertThat(availability.isBookableAt(EXPERT, tenAmUtc.toInstant())).isFalse();
  }

  @Test
  @DisplayName("an explicit block wins over a covering recurring slot")
  void blockWins() {
    ExpertAvailabilityService availability =
        serviceWith(
            slot(
                "RECURRING_SLOT",
                weekdayOf(TEN_AM_IST),
                LocalTime.of(9, 0),
                LocalTime.of(13, 0),
                "Asia/Kolkata"),
            slot("BLOCK", null, LocalTime.of(9, 30), LocalTime.of(10, 30), "Asia/Kolkata"));
    assertThat(availability.isBookableAt(EXPERT, TEN_AM_IST.toInstant())).isFalse();
  }

  @Test
  @DisplayName("a one-off window authorises the time, honouring its valid date range")
  void oneOffHonoursRange() {
    ZonedDateTime when = TEN_AM_IST;
    ExpertAvailabilityService inRange =
        serviceWith(
            new ExpertRepository.AvailabilityRow(
                UUID.randomUUID(),
                "ONE_OFF",
                null,
                LocalTime.of(9, 0),
                LocalTime.of(13, 0),
                "Asia/Kolkata",
                when.toLocalDate(),
                when.toLocalDate(),
                true));
    assertThat(inRange.isBookableAt(EXPERT, when.toInstant())).isTrue();

    ExpertAvailabilityService outOfRange =
        serviceWith(
            new ExpertRepository.AvailabilityRow(
                UUID.randomUUID(),
                "ONE_OFF",
                null,
                LocalTime.of(9, 0),
                LocalTime.of(13, 0),
                "Asia/Kolkata",
                when.toLocalDate().plusDays(1),
                when.toLocalDate().plusDays(2),
                true));
    assertThat(outOfRange.isBookableAt(EXPERT, when.toInstant())).isFalse();
  }

  @Test
  @DisplayName("no slots at all means nothing is bookable")
  void noSlots() {
    assertThat(serviceWith().isBookableAt(EXPERT, TEN_AM_IST.toInstant())).isFalse();
  }
}
