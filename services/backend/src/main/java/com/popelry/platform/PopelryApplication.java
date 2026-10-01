package com.popelry.platform;

import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.boot.context.properties.ConfigurationPropertiesScan;
import org.springframework.data.jpa.repository.config.EnableJpaAuditing;
import org.springframework.scheduling.annotation.EnableAsync;
import org.springframework.scheduling.annotation.EnableScheduling;

/**
 * popelry core backend.
 *
 * <p>Deliberately a modular monolith, not microservices. Every package below is a module with an
 * explicit boundary, communicating through published interfaces only. Extraction into a separate
 * service is a deployment change once a module is a measured bottleneck — not a rewrite.
 *
 * <p>Module dependency direction is enforced by ArchUnit, not by convention.
 */
@SpringBootApplication
@ConfigurationPropertiesScan
@EnableJpaAuditing
@EnableAsync
@EnableScheduling
public class PopelryApplication {

  public static void main(String[] args) {
    SpringApplication.run(PopelryApplication.class, args);
  }
}
