package com.popelry.platform.retention;

import java.time.Instant;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

/**
 * The nightly retention sweep.
 *
 * <p>Runs at 03:15 rather than on the hour: every scheduled job in the estate runs on the hour, and
 * a retention sweep that competes with them for connections is a sweep that finishes late.
 *
 * <p>It calls {@link RetentionService#run} without {@code force}, so it executes only where the
 * environment has deliberately set {@code dry-run: false}. A misconfigured environment produces
 * daily reports rather than daily deletions.
 */
@Component
public class RetentionScheduler {

  private static final Logger log = LoggerFactory.getLogger(RetentionScheduler.class);

  private final RetentionService retention;

  public RetentionScheduler(RetentionService retention) {
    this.retention = retention;
  }

  @Scheduled(cron = "${popelry.retention.cron:0 15 3 * * *}", zone = "UTC")
  public void nightlySweep() {
    Instant startedAt = Instant.now();
    try {
      RetentionService.RetentionRun run = retention.run(startedAt, null, "SYSTEM", false);
      log.info(
          "retention: nightly run complete — executed={} rows_affected={} in {} datasets",
          run.executed(),
          run.rowsAffected(),
          run.datasets().size());
    } catch (RuntimeException e) {
      // Swallowed deliberately. A scheduled job that throws is logged by the framework and, if the
      // failure is persistent, can be treated as a reason to disable the trigger — which would
      // silently turn retention off. Logging and continuing keeps tomorrow's run alive.
      log.error("retention: nightly run failed; no further action taken", e);
    }
  }
}
