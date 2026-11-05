package com.popelry.platform.analytics;

import static org.assertj.core.api.Assertions.assertThat;

import com.fasterxml.jackson.databind.JsonNode;
import com.popelry.platform.support.ApiTestSupport;
import com.popelry.platform.support.ApiTestSupport.Registered;
import java.util.List;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;

/**
 * Stage 8, items D4 and D5 — the technical and business dashboards.
 *
 * <p>The assertions are about shape and access, not values: a suite shares one database, so exact
 * counts are not stable. What must be true is that the endpoints return real aggregates to staff
 * and refuse a customer — presence numbers and money are not customer-visible.
 */
class AnalyticsEndpointsTest extends ApiTestSupport {

  @Test
  @DisplayName("technical and business endpoints return aggregates to staff and refuse a customer")
  void dashboardsAreStaffOnly() {
    Registered ops = register("IN", "en");
    String staff = devToken(List.of("ADMIN"), "IN", ops.userId());

    JsonNode technical = get("/v1/admin/analytics/technical", staff, HttpStatus.OK);
    assertThat(technical.at("/data/generated_at").isNull()).isFalse();
    assertThat(technical.at("/data/intake/requests_total").isNumber()).isTrue();
    assertThat(technical.at("/data/webhooks/backlog").isNumber()).isTrue();
    assertThat(technical.at("/data/bookings_by_state").isArray()).isTrue();
    assertThat(technical.at("/data/payments_by_status").isArray()).isTrue();
    assertThat(technical.at("/data/audit/events_total").isNumber()).isTrue();

    JsonNode business = get("/v1/admin/analytics/business?currency=INR", staff, HttpStatus.OK);
    assertThat(business.at("/data/currency").asText()).isEqualTo("INR");
    assertThat(business.at("/data/captured_volume").isArray()).isTrue();
    assertThat(business.at("/data/refunds").isArray()).isTrue();
    // Balances are ledger-derived and always present for the reporting currency.
    assertThat(business.at("/data/balances/currency").asText()).isEqualTo("INR");
    assertThat(business.at("/data/balances/platform_revenue_minor").isNumber()).isTrue();
    assertThat(business.at("/data/conversion/bookings_total").isNumber()).isTrue();
    assertThat(business.at("/data/bookings_by_category").isArray()).isTrue();

    Registered customer = register("IN", "en");
    get("/v1/admin/analytics/technical", customer.accessToken(), HttpStatus.FORBIDDEN);
    get("/v1/admin/analytics/business", customer.accessToken(), HttpStatus.FORBIDDEN);
  }
}
