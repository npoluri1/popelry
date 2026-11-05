package com.popelry.platform.compliance.emergency;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import com.fasterxml.jackson.annotation.JsonProperty;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.io.IOException;
import java.io.InputStream;
import java.util.Map;

/**
 * The maintained source every emergency number in {@code country_config} is validated against
 * (Stage 9, item E5).
 *
 * <p>Two files move together: {@code docs/EMERGENCY_NUMBERS.md} is the human record — citations,
 * last-checked dates, who checked — and {@code emergency-numbers.json} is this class, the
 * machine-readable half. Nothing here is derived from the database, which is the whole point: a
 * reference that is read out of the row it is supposed to check validates nothing.
 *
 * <p>The reference deliberately carries no fallback. A country it does not know is a country whose
 * numbers cannot be confirmed here, and the reconcile job reports it as unverified rather than
 * matching it against silence.
 */
@JsonIgnoreProperties(ignoreUnknown = true)
public record EmergencyNumberReference(
    String document,
    String revision,
    @JsonProperty("countries") Map<String, CountryReference> countries) {

  /** One country's expected numbers and when they were last confirmed by a person. */
  @JsonIgnoreProperties(ignoreUnknown = true)
  public record CountryReference(String source, String lastChecked, Map<String, String> numbers) {
    public CountryReference {
      numbers = numbers == null ? Map.of() : Map.copyOf(numbers);
    }
  }

  private static final String RESOURCE = "/emergency-numbers.json";

  /**
   * Loads the classpath resource once at startup. A missing or malformed reference is a startup
   * failure on purpose: a system that cannot say what the right emergency number is must not fall
   * back to whatever happens to be in the database.
   */
  public static EmergencyNumberReference load(ObjectMapper mapper) {
    try (InputStream stream = EmergencyNumberReference.class.getResourceAsStream(RESOURCE)) {
      if (stream == null) {
        throw new IllegalStateException(
            "emergency-number reference " + RESOURCE + " is missing from the classpath");
      }
      EmergencyNumberReference reference = mapper.readValue(stream, EmergencyNumberReference.class);
      if (reference.countries() == null || reference.countries().isEmpty()) {
        throw new IllegalStateException("emergency-number reference declares no countries");
      }
      return reference;
    } catch (IOException e) {
      throw new IllegalStateException("emergency-number reference could not be parsed", e);
    }
  }

  /** The expected numbers for a country, or {@code null} when the reference does not cover it. */
  public CountryReference country(String countryCode) {
    return countries == null ? null : countries.get(countryCode);
  }
}
