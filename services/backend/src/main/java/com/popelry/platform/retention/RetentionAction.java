package com.popelry.platform.retention;

/**
 * What a retention sweep is allowed to do to a row.
 *
 * <p>The distinction is not cosmetic. {@code DELETE} destroys the row; {@code ANONYMISE} keeps the
 * row and its shape but removes the personal content. Which one a dataset gets is the decision
 * {@code COMPLIANCE_MATRIX.md} §4 makes when it says "minimise" or "then delete", and the two are
 * not interchangeable — see {@link RetentionDataset} for why the ledger is neither.
 */
public enum RetentionAction {
  /** Remove the row entirely. Only correct where nothing legitimate needs it afterwards. */
  DELETE,

  /**
   * Keep the row, blank or replace the personal content.
   *
   * <p>Used where the row is itself evidence or is referenced by a row that must survive: the
   * message sequence within a consultation, or an AI turn referenced by an action log.
   */
  ANONYMISE,

  /**
   * Nothing is removed. The dataset is listed so the report can prove it was considered and
   * deliberately left alone, rather than being silently absent from the sweep.
   */
  RETAIN
}
