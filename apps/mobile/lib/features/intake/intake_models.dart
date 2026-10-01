/// Intake response models.
///
/// A hand-written mirror of the **backend's** `POST /v1/intake` contract, not the
/// AI platform's. That distinction is the whole reason this file changed: the
/// backend wraps its payload in `{success, data}` (unwrapped by `ApiClient`), sends
/// a flat `safety_flags` list, and returns the ranked expert list under `matching`.
/// It has no `safety` object and no `escalation` on the success path — an emergency
/// is a `422` whose `error.details.escalation` carries the local numbers.
///
/// Hand-written rather than generated because the codegen target does not exist
/// yet; when it does, these are replaced and the parsing tests are the check
/// that the generator and the server agree.
///
/// Parsing is defensive in one direction only. Every field the server always
/// sends is required, and every field it may omit is nullable with a default.
/// A parse that threw on a missing optional field would fail a whole request
/// over a label, which is exactly the failure the server already avoids by
/// defaulting `intent` to `unclassified`.
library;

class EmergencyContact {
  const EmergencyContact({required this.service, required this.number});

  final String service;
  final String number;

  factory EmergencyContact.fromJson(Map<String, dynamic> json) => EmergencyContact(
    service: json['service'] as String? ?? '',
    number: json['number'] as String? ?? '',
  );
}

/// Present when the safety pipeline halted the flow.
///
/// On the backend contract this arrives in the **error** envelope —
/// `error.details.escalation` on a `422 EMERGENCY_DETECTED` — not in the success
/// body, and the controller builds an [IntakeResult] from it. The `safety.escalation`
/// shape is still accepted so a response from either service parses.
class IntakeEscalation {
  const IntakeEscalation({
    required this.detected,
    required this.message,
    required this.contacts,
    required this.flowHalted,
  });

  final bool detected;
  final String message;
  final List<EmergencyContact> contacts;
  final bool flowHalted;

  /// Null when the service sent no escalation, which is the normal case.
  static IntakeEscalation? fromJson(Object? json) {
    if (json is! Map<String, dynamic>) return null;

    final rawContacts = json['contacts'];
    final contacts = rawContacts is List
        ? rawContacts
              .whereType<Map<String, dynamic>>()
              .map(EmergencyContact.fromJson)
              .toList(growable: false)
        : const <EmergencyContact>[];

    return IntakeEscalation(
      detected: json['detected'] as bool? ?? false,
      message: json['message'] as String? ?? '',
      contacts: contacts,
      // Defaults to false. Treating an unparseable escalation as "halted" would
      // block a legitimate consultation on a malformed field.
      flowHalted: json['flow_halted'] as bool? ?? false,
    );
  }
}

class IntakeSafety {
  const IntakeSafety({required this.flags, required this.escalation});

  final List<String> flags;
  final IntakeEscalation? escalation;

  /// The AI platform's nested shape (`safety.flags` / `safety.escalation`).
  factory IntakeSafety.fromJson(Map<String, dynamic> json) {
    return IntakeSafety.fromBackend(json['flags'], json['escalation']);
  }

  /// The backend's shape: a flat `safety_flags` list and a separately-carried
  /// escalation.
  factory IntakeSafety.fromBackend(Object? rawFlags, Object? rawEscalation) {
    return IntakeSafety(
      flags: rawFlags is List
          ? rawFlags.whereType<String>().toList(growable: false)
          : const <String>[],
      escalation: IntakeEscalation.fromJson(rawEscalation),
    );
  }

  static const IntakeSafety empty = IntakeSafety(flags: <String>[], escalation: null);
}

/// Per-request AI accounting. Cost and latency are per request, not aggregated,
/// because unit economics per consultation are computed from these numbers.
class IntakeObservability {
  const IntakeObservability({
    required this.model,
    required this.promptVersion,
    required this.latencyMs,
    required this.tokensIn,
    required this.tokensOut,
    required this.revalidationNotes,
  });

  final String model;
  final String promptVersion;
  final int latencyMs;
  final int tokensIn;
  final int tokensOut;

  /// Why the server corrected the model, if it did. A non-empty list means the
  /// classification that came back is not the one the model produced.
  final List<String> revalidationNotes;

  factory IntakeObservability.fromJson(Map<String, dynamic> json) {
    final rawNotes = json['revalidation_notes'];
    return IntakeObservability(
      model: json['model'] as String? ?? 'unknown',
      promptVersion: json['prompt_version'] as String? ?? 'unknown',
      // `num`, not `int`: a JSON number that arrives as `5.0` fails an `as int`
      // cast, and latency is not worth failing a request over.
      latencyMs: (json['latency_ms'] as num?)?.toInt() ?? 0,
      tokensIn: (json['tokens_in'] as num?)?.toInt() ?? 0,
      tokensOut: (json['tokens_out'] as num?)?.toInt() ?? 0,
      revalidationNotes: rawNotes is List
          ? rawNotes.whereType<String>().toList(growable: false)
          : const <String>[],
    );
  }

  static const IntakeObservability empty = IntakeObservability(
    model: 'unknown',
    promptVersion: 'unknown',
    latencyMs: 0,
    tokensIn: 0,
    tokensOut: 0,
    revalidationNotes: <String>[],
  );
}

/// One ranked expert from the backend's matching result.
///
/// The client renders the order it is given. It never re-ranks: a client that can
/// re-order is a client that can decide who gets a paid session.
class RankedExpert {
  const RankedExpert({
    required this.expertId,
    required this.name,
    required this.headline,
    required this.score,
    required this.reasons,
    required this.warnings,
    required this.availableNow,
    required this.currency,
    required this.city,
    required this.ratingAvg,
    required this.ratingCount,
    required this.matchedSkills,
    required this.pricePerMinuteMinor,
  });

  final String expertId;
  final String name;
  final String headline;
  final double score;
  final List<String> reasons;
  final List<String> warnings;
  final bool availableNow;
  final String currency;
  final String? city;
  final double ratingAvg;
  final int ratingCount;
  final List<String> matchedSkills;
  final int? pricePerMinuteMinor;

  factory RankedExpert.fromJson(Map<String, dynamic> json) {
    List<String> strings(Object? value) => value is List
        ? value.whereType<String>().toList(growable: false)
        : const <String>[];

    return RankedExpert(
      expertId: json['expert_id'] as String? ?? '',
      name: json['name'] as String? ?? '',
      headline: json['headline'] as String? ?? '',
      score: (json['score'] as num?)?.toDouble() ?? 0,
      reasons: strings(json['reasons']),
      warnings: strings(json['warnings']),
      availableNow: json['available_now'] as bool? ?? false,
      currency: json['currency'] as String? ?? '',
      city: json['city'] as String?,
      ratingAvg: (json['rating_avg'] as num?)?.toDouble() ?? 0,
      ratingCount: (json['rating_count'] as num?)?.toInt() ?? 0,
      matchedSkills: strings(json['matched_skills']),
      pricePerMinuteMinor: (json['price_per_minute_minor'] as num?)?.toInt(),
    );
  }
}

/// The ranked, explained list the backend returns alongside a classification.
class IntakeMatching {
  const IntakeMatching({
    required this.experts,
    required this.considered,
    required this.degraded,
    required this.noSupply,
  });

  final List<RankedExpert> experts;
  final int considered;

  /// True when the ranking engine was unreachable and the order is not
  /// personalised. Surfaced, not hidden: a customer seeing an unranked list is a
  /// small problem; a customer seeing a silently wrong one is not.
  final bool degraded;
  final bool noSupply;

  factory IntakeMatching.fromJson(Object? json) {
    if (json is! Map<String, dynamic>) return empty;
    final rawExperts = json['experts'];
    return IntakeMatching(
      experts: rawExperts is List
          ? rawExperts
                .whereType<Map<String, dynamic>>()
                .map(RankedExpert.fromJson)
                .where((expert) => expert.expertId.isNotEmpty)
                .toList(growable: false)
          : const <RankedExpert>[],
      considered: (json['considered'] as num?)?.toInt() ?? 0,
      degraded: json['degraded'] as bool? ?? false,
      noSupply: json['no_supply'] as bool? ?? false,
    );
  }

  static const IntakeMatching empty = IntakeMatching(
    experts: <RankedExpert>[],
    considered: 0,
    degraded: false,
    noSupply: false,
  );
}

class IntakeResult {
  const IntakeResult({
    required this.sessionId,
    required this.intent,
    required this.categoryKey,
    required this.subcategoryKey,
    required this.location,
    required this.language,
    required this.urgency,
    required this.skillsRequired,
    required this.recommendedAction,
    required this.clarifyingQuestions,
    required this.aiSummary,
    required this.confidence,
    required this.safety,
    required this.disclosure,
    required this.observability,
    required this.matching,
  });

  final String sessionId;
  final String intent;
  final String? categoryKey;
  final String? subcategoryKey;
  final String? location;
  final String language;
  final String urgency;
  final List<String> skillsRequired;
  final String recommendedAction;
  final List<String> clarifyingQuestions;
  final String? aiSummary;
  final double confidence;
  final IntakeSafety safety;

  /// `ai_assistant` or `human_expert`. FSD 8.8: the customer must always know
  /// which one they are talking to, so this is rendered from the response and
  /// never hard-coded in the UI.
  final String disclosure;

  final IntakeObservability observability;
  final IntakeMatching matching;

  bool get isEmergency => safety.escalation?.flowHalted ?? false;

  factory IntakeResult.fromJson(Map<String, dynamic> json) {
    final rawSkills = json['skills_required'];
    final rawQuestions = json['clarifying_questions'];
    // The backend sends a flat `safety_flags`; the AI platform nests them under
    // `safety`. Both are read so a response from either service parses, and the
    // nested block is also where an escalation lives on that shape.
    final Map<String, dynamic>? nestedSafety =
        json['safety'] as Map<String, dynamic>?;

    return IntakeResult(
      sessionId: json['session_id'] as String? ?? '',
      intent: json['intent'] as String? ?? 'unclassified',
      categoryKey: json['category_key'] as String?,
      subcategoryKey: json['subcategory_key'] as String?,
      location: json['location'] as String?,
      language: json['language'] as String? ?? 'en',
      urgency: json['urgency'] as String? ?? 'NORMAL',
      skillsRequired: rawSkills is List
          ? rawSkills.whereType<String>().toList(growable: false)
          : const <String>[],
      recommendedAction: json['recommended_action'] as String? ?? 'AI_ANSWER',
      clarifyingQuestions: rawQuestions is List
          ? rawQuestions
                .whereType<Map<String, dynamic>>()
                .map((question) => question['q'] as String? ?? '')
                .where((question) => question.isNotEmpty)
                .toList(growable: false)
          : const <String>[],
      aiSummary: json['ai_summary'] as String?,
      confidence: (json['confidence'] as num?)?.toDouble() ?? 0,
      safety: IntakeSafety.fromBackend(
        json['safety_flags'] ?? nestedSafety?['flags'],
        nestedSafety?['escalation'],
      ),
      disclosure: json['disclosure'] as String? ?? 'ai_assistant',
      observability: IntakeObservability.fromJson(
        json['observability'] as Map<String, dynamic>? ?? const <String, dynamic>{},
      ),
      matching: IntakeMatching.fromJson(json['matching']),
    );
  }

  /// The emergency case.
  ///
  /// The backend answers a `422 EMERGENCY_DETECTED` rather than a success with a
  /// flag, because the normal flow genuinely is not happening — no classification,
  /// no ranking, no expert. This factory turns that error back into the one thing
  /// the customer needs to see, without the UI having to render an error *and* a
  /// result for the same request.
  factory IntakeResult.emergency({
    required IntakeEscalation escalation,
    required String disclosure,
  }) {
    return IntakeResult(
      sessionId: '',
      intent: 'emergency',
      categoryKey: null,
      subcategoryKey: null,
      location: null,
      language: 'en',
      urgency: 'EMERGENCY',
      skillsRequired: const <String>[],
      recommendedAction: 'EMERGENCY_GUIDANCE',
      clarifyingQuestions: const <String>[],
      aiSummary: escalation.message.isEmpty ? null : escalation.message,
      confidence: 0,
      safety: IntakeSafety(
        flags: const <String>['EMERGENCY_DETECTED'],
        escalation: escalation,
      ),
      disclosure: disclosure,
      observability: IntakeObservability.empty,
      matching: IntakeMatching.empty,
    );
  }
}
