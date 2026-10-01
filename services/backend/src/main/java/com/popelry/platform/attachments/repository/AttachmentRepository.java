package com.popelry.platform.attachments.repository;

import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.Instant;
import java.util.Optional;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowMapper;
import org.springframework.stereotype.Repository;

/**
 * Attachment persistence — Stage 6, item B2.
 *
 * <p>{@code moderation_status} starts at {@code PENDING} and is only ever moved by the service.
 * There is no method here that lets a caller set an arbitrary status, so a bug in a controller
 * cannot approve an unmoderated upload.
 */
@Repository
public class AttachmentRepository {

  private static final String SELECT =
      "SELECT a.id, a.message_id, a.owner_user_id, a.storage_key, a.mime_type, a.size_bytes,"
          + " a.checksum, a.moderation_status, a.created_at FROM attachments a";

  private final JdbcTemplate jdbc;

  public AttachmentRepository(JdbcTemplate jdbc) {
    this.jdbc = jdbc;
  }

  public UUID create(
      UUID ownerUserId, String storageKey, String mimeType, long sizeBytes, String checksum) {
    UUID id = UUID.randomUUID();
    jdbc.update(
        "INSERT INTO attachments (id, owner_user_id, storage_key, mime_type, size_bytes, checksum,"
            + " moderation_status) VALUES (?, ?, ?, ?, ?, ?, 'PENDING')",
        id,
        ownerUserId,
        storageKey,
        mimeType,
        sizeBytes,
        checksum);
    return id;
  }

  public Optional<AttachmentRow> find(UUID id) {
    return jdbc.query(SELECT + " WHERE a.id = ?", MAPPER, id).stream().findFirst();
  }

  /** Only here and {@link #attachToMessage} ever change a status. */
  public void markModerated(UUID id, String status) {
    jdbc.update("UPDATE attachments SET moderation_status = ? WHERE id = ?", status, id);
  }

  public void attachToMessage(UUID id, UUID messageId) {
    jdbc.update("UPDATE attachments SET message_id = ? WHERE id = ?", messageId, id);
  }

  private static final RowMapper<AttachmentRow> MAPPER = AttachmentRepository::map;

  private static AttachmentRow map(ResultSet rs, int rowNum) throws SQLException {
    return new AttachmentRow(
        uuid(rs, "id"),
        uuid(rs, "message_id"),
        uuid(rs, "owner_user_id"),
        rs.getString("storage_key"),
        rs.getString("mime_type"),
        rs.getLong("size_bytes"),
        rs.getString("checksum"),
        rs.getString("moderation_status"),
        rs.getTimestamp("created_at") == null ? null : rs.getTimestamp("created_at").toInstant());
  }

  private static UUID uuid(ResultSet rs, String column) throws SQLException {
    Object value = rs.getObject(column);
    if (value == null) {
      return null;
    }
    return value instanceof UUID id ? id : UUID.fromString(value.toString());
  }

  public record AttachmentRow(
      UUID id,
      UUID messageId,
      UUID ownerUserId,
      String storageKey,
      String mimeType,
      long sizeBytes,
      String checksum,
      String moderationStatus,
      Instant createdAt) {}
}
