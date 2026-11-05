package com.popelry.platform.analytics.api;

import com.popelry.platform.analytics.service.AdminAnalyticsService;
import com.popelry.platform.analytics.service.AdminAnalyticsService.Overview;
import com.popelry.platform.analytics.service.BusinessAnalyticsService;
import com.popelry.platform.analytics.service.BusinessAnalyticsService.BusinessSnapshot;
import com.popelry.platform.analytics.service.TechnicalAnalyticsService;
import com.popelry.platform.analytics.service.TechnicalAnalyticsService.TechnicalSnapshot;
import com.popelry.platform.common.web.ApiResponse;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/**
 * The operations dashboard's read-only back half.
 *
 * <p>Same staff-only authority shape as the webhook and refund surfaces — presence numbers can
 * reveal how busy a market is, dollar figures are cost-proximate, and the whole point is to tell
 * operators something a customer must not learn. No query here writes.
 */
@RestController
@RequestMapping("/v1/admin/analytics")
@PreAuthorize(
    "hasAnyAuthority('ROLE_SUPPORT','ROLE_COMPLIANCE','ROLE_ADMIN','ROLE_SUPER_ADMIN','ROLE_COUNTRY_ADMIN')")
public class AdminAnalyticsController {

  private final AdminAnalyticsService analytics;
  private final TechnicalAnalyticsService technical;
  private final BusinessAnalyticsService business;

  public AdminAnalyticsController(
      AdminAnalyticsService analytics,
      TechnicalAnalyticsService technical,
      BusinessAnalyticsService business) {
    this.analytics = analytics;
    this.technical = technical;
    this.business = business;
  }

  /** One point-in-time snapshot of supply, demand and operations. */
  @GetMapping("/overview")
  public ApiResponse<Overview> overview() {
    return ApiResponse.ok(analytics.overview());
  }

  /**
   * System-health signals: intake latency, the webhook queue, state distributions, audit volume.
   */
  @GetMapping("/technical")
  public ApiResponse<TechnicalSnapshot> technical() {
    return ApiResponse.ok(technical.technical());
  }

  /**
   * Commercial signals: captured volume, refunds, ledger balances and conversion.
   *
   * @param currency the reporting currency for ledger balances; defaults to INR
   */
  @GetMapping("/business")
  public ApiResponse<BusinessSnapshot> business(
      @RequestParam(name = "currency", required = false, defaultValue = "INR") String currency) {
    return ApiResponse.ok(business.business(currency));
  }
}
