package com.popelry.platform.compliance.emergency;

import com.fasterxml.jackson.databind.ObjectMapper;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

/**
 * Loads the maintained emergency-number reference once, at startup.
 *
 * <p>A bean rather than a lazy static so a test can replace it with its own reference, and a
 * startup failure rather than a runtime fallback: if the reference cannot be read, the service that
 * answers "is this the right ambulance number?" must not start and quietly check rows against
 * nothing.
 */
@Configuration
public class EmergencyNumberConfiguration {

  @Bean
  EmergencyNumberReference emergencyNumberReference(ObjectMapper mapper) {
    return EmergencyNumberReference.load(mapper);
  }
}
