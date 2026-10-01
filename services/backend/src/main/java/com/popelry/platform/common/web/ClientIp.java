package com.popelry.platform.common.web;

import java.lang.annotation.Documented;
import java.lang.annotation.ElementType;
import java.lang.annotation.Retention;
import java.lang.annotation.RetentionPolicy;
import java.lang.annotation.Target;

/**
 * Binds the caller's IP address.
 *
 * <p>A named resolver rather than {@code HttpServletRequest} in every signature, because the value
 * is stored in an {@code inet} column: it must be an address or null, never a {@code
 * X-Forwarded-For} chain like {@code "1.2.3.4, 10.0.0.1"}, which fails the column's cast and turns
 * a login into a 500.
 */
@Documented
@Target(ElementType.PARAMETER)
@Retention(RetentionPolicy.RUNTIME)
public @interface ClientIp {}
