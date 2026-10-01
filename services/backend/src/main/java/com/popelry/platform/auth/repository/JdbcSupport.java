package com.popelry.platform.auth.repository;

import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.UUID;

/**
 * Time and id conversions shared by the identity repositories.
 *
 * <p>Everything is read and written as {@link OffsetDateTime} in UTC rather than through {@link
 * java.sql.Timestamp}, which is interpreted in the JVM default zone. That difference is invisible
 * until a token expiry is checked in a container that is not running UTC, and then it is a session
 * that expires fifteen minutes early or an OTP that outlives its window.
 */
final class JdbcSupport {

  private JdbcSupport() {}

  static OffsetDateTime utc(Instant instant) {
    return instant == null ? null : instant.atOffset(ZoneOffset.UTC);
  }

  static Instant instant(ResultSet rs, String column) throws SQLException {
    OffsetDateTime value = rs.getObject(column, OffsetDateTime.class);
    return value == null ? null : value.toInstant();
  }

  static Instant instant(ResultSet rs, int column) throws SQLException {
    OffsetDateTime value = rs.getObject(column, OffsetDateTime.class);
    return value == null ? null : value.toInstant();
  }

  static UUID uuid(ResultSet rs, String column) throws SQLException {
    Object value = rs.getObject(column);
    if (value == null) {
      return null;
    }
    return value instanceof UUID id ? id : UUID.fromString(value.toString());
  }
}
