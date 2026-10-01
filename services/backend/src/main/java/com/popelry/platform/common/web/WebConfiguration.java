package com.popelry.platform.common.web;

import java.util.List;
import org.springframework.context.annotation.Configuration;
import org.springframework.web.method.support.HandlerMethodArgumentResolver;
import org.springframework.web.servlet.config.annotation.WebMvcConfigurer;

/** Wires the custom argument resolvers into the MVC layer. */
@Configuration
public class WebConfiguration implements WebMvcConfigurer {

  private final ClientIpArgumentResolver clientIpArgumentResolver;

  public WebConfiguration(ClientIpArgumentResolver clientIpArgumentResolver) {
    this.clientIpArgumentResolver = clientIpArgumentResolver;
  }

  @Override
  public void addArgumentResolvers(List<HandlerMethodArgumentResolver> resolvers) {
    resolvers.add(clientIpArgumentResolver);
  }
}
