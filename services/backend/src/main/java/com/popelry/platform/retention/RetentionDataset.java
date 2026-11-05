package com.popelry.platform.retention;

/**
 * Every dataset a retention sweep may consider, with the policy {@code COMPLIANCE_MATRIX.md} §4
 * states for it.
 *
 * <p>This enum is the policy. The default period lives here rather than in YAML so that a
 * deployment which forgets to configure retention still enforces the documented one — retention
 * configured as "whatever the environment felt like" is how personal data outlives its purpose
 * silently. YAML can lengthen a period; {@link RetentionPolicy} refuses to let it fall below the
 * floor or exceed the ceiling.
 *
 * <p>Adding a table here is how a new personal dataset becomes governed. A dataset that is not
 * listed is a dataset no job will ever touch.
 */
public enum RetentionDataset {
  // --- Authentication artefacts. Short-lived by design, and useless once expired. -----------

  OTP_CHALLENGES(
      "otp_challenges",
      RetentionAction.DELETE,
      30,
      "One-time codes, their HMACs and the phone number a code was sent to. Nothing legitimate"
          + " reads a challenge after it has expired."),
  WEBAUTHN_CHALLENGES(
      "webauthn_challenges",
      RetentionAction.DELETE,
      30,
      "Registration/assertion challenges. Consumed or expired within seconds; retained only to"
          + " investigate a failed registration."),
  REFRESH_TOKENS(
      "refresh_tokens",
      RetentionAction.DELETE,
      30,
      "Session tokens. Kept past expiry so token-reuse detection can see the family, then"
          + " dropped once the family is dead."),
  LOGIN_ATTEMPTS(
      "login_attempts",
      RetentionAction.DELETE,
      90,
      "Authentication attempt history, including IP address. Retained for fraud investigation,"
          + " which is a shorter horizon than the record itself."),

  // --- Customer conversation. Sensitive, and the longest-lived personal content. -------------

  MESSAGES(
      "messages",
      RetentionAction.ANONYMISE,
      365,
      "Chat content. The row and its position in the conversation sequence are kept so a"
          + " transcript still reads coherently to an investigator; the body is what expires."),
  ATTACHMENTS(
      "attachments",
      RetentionAction.DELETE,
      365,
      "Uploaded photos, video and documents. Content, not metadata, and the content is the"
          + " personal data."),

  // --- AI history. "Minimise or anonymise" is the instruction; minimising only is not an option
  //     the platform gets to choose on the user's behalf. ---------------------------------------

  AI_MESSAGES(
      "ai_messages",
      RetentionAction.ANONYMISE,
      90,
      "Prompts and completions. Redacted content is already maintained in content_redacted; the"
          + " raw text is what expires."),
  AI_ACTIONS(
      "ai_actions",
      RetentionAction.DELETE,
      180,
      "Tool-call arguments and results, which routinely quote the user. Kept long enough to"
          + " answer \"what did the AI do on my behalf\"."),

  // --- Supply-side documents. "Restricted storage, defined retention, then delete". -------------

  EXPERT_DOCUMENTS(
      "expert_documents",
      RetentionAction.DELETE,
      1825,
      "Identity and qualification evidence. Deliberately longer than chat: an expert's proof of"
          + " licence is what the platform's own trust claim rests on."),

  // --- Operational noise. --------------------------------------------------------------------

  NOTIFICATIONS(
      "notifications",
      RetentionAction.DELETE,
      180,
      "Push/email notification records. Read state has no value once old."),

  // --- Legal hold. Listed so the report can show they were considered. ------------------------

  LEDGER_ENTRIES(
      "ledger_entries",
      RetentionAction.RETAIN,
      0,
      "Financial records: legal/accounting retention, append-only. Not a policy preference —"
          + " deleting them would break the double-entry invariant the whole money path rests"
          + " on."),
  PAYMENTS(
      "payments",
      RetentionAction.RETAIN,
      0,
      "Payment records: legal/accounting retention. Provider references are the reconciliation"
          + " trail."),
  REFUNDS(
      "refunds",
      RetentionAction.RETAIN,
      0,
      "Refund records: legal/accounting retention, and the evidence a dispute turns on."),
  AUDIT_LOGS(
      "audit_logs",
      RetentionAction.RETAIN,
      0,
      "Governance trail. Append-only by database trigger, and kept because COMPLIANCE_MATRIX §7"
          + " requires evidence preservation after an incident."),
  CONSENTS(
      "consents",
      RetentionAction.RETAIN,
      0,
      "Consent evidence. Withdrawal already appends rather than overwrites, so the record of what"
          + " was agreed, and when, must survive the person.");

  private final String table;
  private final RetentionAction action;
  private final int defaultPeriodDays;
  private final String rationale;

  RetentionDataset(String table, RetentionAction action, int defaultPeriodDays, String rationale) {
    this.table = table;
    this.action = action;
    this.defaultPeriodDays = defaultPeriodDays;
    this.rationale = rationale;
  }

  public String table() {
    return table;
  }

  public RetentionAction action() {
    return action;
  }

  public int defaultPeriodDays() {
    return defaultPeriodDays;
  }

  public String rationale() {
    return rationale;
  }

  /** True when nothing in a retention sweep may touch this dataset, whatever the configuration. */
  public boolean underLegalHold() {
    return action == RetentionAction.RETAIN;
  }
}
