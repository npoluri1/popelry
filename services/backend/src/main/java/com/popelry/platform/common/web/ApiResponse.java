package com.popelry.platform.common.web;

import com.fasterxml.jackson.annotation.JsonProperty;
import java.time.Instant;
import org.slf4j.MDC;

/** The success envelope from API_SPEC §1: {@code {success, data, meta}}. */
public record ApiResponse<T>(boolean success, T data, Meta meta) {

  public static <T> ApiResponse<T> ok(T data) {
    return new ApiResponse<>(true, data, Meta.now());
  }

  public record Meta(@JsonProperty("request_id") String requestId, Instant timestamp) {
    static Meta now() {
      return new Meta(MDC.get("requestId"), Instant.now());
    }
  }
}
