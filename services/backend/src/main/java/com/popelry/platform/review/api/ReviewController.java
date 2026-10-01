package com.popelry.platform.review.api;

import com.fasterxml.jackson.annotation.JsonProperty;
import com.popelry.platform.auth.AuthenticatedPrincipal;
import com.popelry.platform.common.web.ApiResponse;
import com.popelry.platform.review.service.ComplaintService;
import com.popelry.platform.review.service.ReviewService;
import jakarta.validation.Valid;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import java.util.List;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;

/**
 * Trust surfaces — Stage 8: reviews on completed bookings and complaints anywhere.
 *
 * <p>Reviews move the booking to its terminal REVIEWED state and are permanent; the anti-gaming
 * rules live in {@link ReviewService} and the database triggers, so a client can only succeed at
 * reviewing honestly.
 */
@RestController
public class ReviewController {

  private final ReviewService reviews;
  private final ComplaintService complaints;

  public ReviewController(ReviewService reviews, ComplaintService complaints) {
    this.reviews = reviews;
    this.complaints = complaints;
  }

  @PostMapping("/v1/bookings/{bookingId}/review")
  public ResponseEntity<ApiResponse<ReviewService.ReviewView>> review(
      @AuthenticationPrincipal Jwt jwt,
      @PathVariable UUID bookingId,
      @Valid @RequestBody CreateReviewRequest request) {
    ReviewService.ReviewView created =
        reviews.create(
            AuthenticatedPrincipal.from(jwt).userId(),
            bookingId,
            request.expertiseRating(),
            request.communicationRating(),
            request.punctualityRating(),
            request.valueRating(),
            request.overallRating(),
            request.comment());
    return ResponseEntity.status(HttpStatus.CREATED).body(ApiResponse.ok(created));
  }

  @PostMapping("/v1/complaints")
  public ResponseEntity<ApiResponse<ComplaintService.ComplaintView>> complaint(
      @AuthenticationPrincipal Jwt jwt, @Valid @RequestBody CreateComplaintRequest request) {
    ComplaintService.ComplaintView created =
        complaints.create(
            AuthenticatedPrincipal.from(jwt).userId(),
            request.bookingId(),
            request.category(),
            request.severity(),
            request.description());
    return ResponseEntity.status(HttpStatus.CREATED).body(ApiResponse.ok(created));
  }

  @GetMapping("/v1/complaints")
  public ApiResponse<List<ComplaintService.ComplaintView>> myComplaints(
      @AuthenticationPrincipal Jwt jwt) {
    return ApiResponse.ok(complaints.list(AuthenticatedPrincipal.from(jwt).userId()));
  }

  public record CreateReviewRequest(
      @JsonProperty("expertise_rating") @NotNull @Min(1) @Max(5) Integer expertiseRating,
      @JsonProperty("communication_rating") @NotNull @Min(1) @Max(5) Integer communicationRating,
      @JsonProperty("punctuality_rating") @NotNull @Min(1) @Max(5) Integer punctualityRating,
      @JsonProperty("value_rating") @NotNull @Min(1) @Max(5) Integer valueRating,
      @JsonProperty("overall_rating") @NotNull @Min(1) @Max(5) Integer overallRating,
      @JsonProperty("comment") @Size(max = 2000) String comment) {}

  public record CreateComplaintRequest(
      @JsonProperty("booking_id") UUID bookingId,
      @JsonProperty("category") @NotBlank String category,
      @JsonProperty("severity") @NotBlank String severity,
      @JsonProperty("description") @NotBlank @Size(max = 4000) String description) {}
}
