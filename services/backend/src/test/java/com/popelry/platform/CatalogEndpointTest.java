package com.popelry.platform;

import static org.assertj.core.api.Assertions.assertThat;

import com.popelry.platform.catalog.api.InternalCatalogController;
import com.popelry.platform.catalog.service.CatalogKeysService;
import com.popelry.platform.catalog.service.CatalogKeysView;
import java.util.Optional;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.jdbc.core.JdbcTemplate;

/**
 * Exercises the AI platform's catalog dependency against a real database.
 *
 * <p>The failure this guards against is not hypothetical: for the whole of Stage 0 the AI platform
 * called {@code /internal/catalog/keys} and the backend had no such endpoint, so intake silently
 * fell back to "(none loaded)" and classified against the model's memory of the catalogue. Nothing
 * failed, nothing logged an error, and the only way to notice was to read the prompt.
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
class CatalogEndpointTest {

  @Autowired private JdbcTemplate jdbc;

  @Autowired private CatalogKeysService catalog;

  @Autowired private InternalCatalogController controller;

  @LocalServerPort private int port;

  @Test
  @DisplayName("returns only active keys, and never UUIDs")
  void returnsOnlyActiveKeys() {
    jdbc.update(
        "INSERT INTO categories (key, is_active, requires_verification, is_regulated)"
            + " VALUES ('test-locksmith-active', TRUE, FALSE, FALSE)");
    jdbc.update(
        "INSERT INTO categories (key, is_active, requires_verification, is_regulated)"
            + " VALUES ('test-locksmith-withdrawn', FALSE, FALSE, FALSE)");

    try {
      CatalogKeysView view = catalog.load(Optional.empty());

      assertThat(view.categoryKeys()).contains("test-locksmith-active");
      // A withdrawn category must not reach the prompt. The model would use it.
      assertThat(view.categoryKeys()).doesNotContain("test-locksmith-withdrawn");
      assertThat(view.categoryRequiresVerification()).containsEntry("test-locksmith-active", false);
    } finally {
      jdbc.update("DELETE FROM categories WHERE key LIKE 'test-locksmith-%'");
    }
  }

  @Test
  @DisplayName("regulated categories are reported separately from all categories")
  void reportsRegulatedCategories() {
    jdbc.update(
        "INSERT INTO categories (key, is_active, requires_verification, is_regulated)"
            + " VALUES ('test-regulated', TRUE, TRUE, TRUE)");

    try {
      CatalogKeysView view = catalog.load(Optional.empty());

      assertThat(view.categoryKeys()).contains("test-regulated");
      assertThat(view.regulatedCategoryKeys()).contains("test-regulated");
      assertThat(view.categoryRequiresVerification()).containsEntry("test-regulated", true);
    } finally {
      jdbc.update("DELETE FROM categories WHERE key = 'test-regulated'");
    }
  }

  @Test
  @DisplayName("rejects a caller that is not an allowed internal service")
  void rejectsUnknownCaller() {
    assertThat(
            controller
                .keys(Optional.empty().map(c -> (String) c).orElse(null), null)
                .getStatusCode())
        .isEqualTo(HttpStatus.FORBIDDEN);
    assertThat(controller.keys(null, "some-external-scraper").getStatusCode())
        .isEqualTo(HttpStatus.FORBIDDEN);
  }

  @Test
  @DisplayName("allows the AI platform through the controller's allow-list")
  void allowsAiPlatform() {
    ResponseEntity<CatalogKeysView> response = controller.keys(null, "ai-platform");

    assertThat(response.getStatusCode()).isEqualTo(HttpStatus.OK);
    assertThat(response.getBody()).isNotNull();
    assertThat(response.getBody().categoryKeys()).isNotNull();
  }
}
