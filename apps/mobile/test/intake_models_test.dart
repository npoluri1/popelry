import 'package:flutter_test/flutter_test.dart';
import 'package:popelry/features/intake/intake_models.dart';

/// The parsing tests are the contract test for the mobile client.
///
/// They are written from the **backend's** `POST /v1/intake` response shape — the
/// shape the app actually consumes — so a change to that contract shows up as a
/// failing test rather than as a null field in a widget after a release. The
/// nested `safety` shape is still covered, because a response from the AI platform
/// must not crash a client that is pointed at it during debugging.
void main() {
  Map<String, dynamic> basePayload() => <String, dynamic>{
    'session_id': '8f5c1f9e-0000-4000-8000-000000000001',
    'intent': 'auto_troubleshooting',
    'category_key': 'AUTO',
    'subcategory_key': 'AUTO_DIAGNOSTICS',
    'location': 'Singapore',
    'language': 'en',
    'urgency': 'NORMAL',
    'skills_required': <String>['engine_diagnostics'],
    'recommended_action': 'HUMAN_EXPERT',
    'clarifying_questions': <Map<String, dynamic>>[
      <String, dynamic>{'q': 'Petrol or electric?', 'type': 'SINGLE_CHOICE', 'options': <String>[]},
    ],
    'ai_summary': 'Engine noise reported.',
    'confidence': 0.82,
    // The backend sends a flat list, not a nested `safety` object.
    'safety_flags': <String>[],
    'disclosure': 'ai_assistant',
    'observability': <String, dynamic>{
      'model': 'mock-1',
      'prompt_version': 'intake.v1',
      'latency_ms': 12,
      'tokens_in': 30,
      'tokens_out': 60,
      'revalidation_notes': <String>[],
    },
    'matching': <String, dynamic>{
      'considered': 3,
      'degraded': false,
      'no_supply': false,
      'weights': <String, dynamic>{'skill_fit': 0.35},
      'experts': <Map<String, dynamic>>[
        <String, dynamic>{
          'expert_id': '1ebb9f31-4d90-4ace-bd4c-20c8ad30a971',
          'name': 'Aarav Menon',
          'headline': 'Applied AI and LLM systems',
          'score': 78.33,
          'reasons': <String>['covers all 1 skills needed', 'rated 4.9 by 412 customers'],
          'warnings': <String>[],
          'available_now': true,
          'currency': 'INR',
          'city': 'Bengaluru',
          'rating_avg': 4.9,
          'rating_count': 412,
          'matched_skills': <String>['engine_diagnostics'],
          'missing_skills': <String>[],
          'price_per_minute_minor': 2000,
        },
      ],
    },
  };

  group('IntakeResult.fromJson (backend contract)', () {
    test('parses a full payload', () {
      final IntakeResult result = IntakeResult.fromJson(basePayload());

      expect(result.intent, 'auto_troubleshooting');
      expect(result.categoryKey, 'AUTO');
      expect(result.subcategoryKey, 'AUTO_DIAGNOSTICS');
      expect(result.recommendedAction, 'HUMAN_EXPERT');
      expect(result.urgency, 'NORMAL');
      expect(result.confidence, closeTo(0.82, 0.0001));
      expect(result.skillsRequired, <String>['engine_diagnostics']);
      expect(result.clarifyingQuestions, <String>['Petrol or electric?']);
      expect(result.disclosure, 'ai_assistant');
      expect(result.observability.model, 'mock-1');
      expect(result.observability.latencyMs, 12);
      expect(result.isEmergency, isFalse);
    });

    test('reads the ranked experts the backend returns under matching', () {
      final IntakeResult result = IntakeResult.fromJson(basePayload());

      expect(result.matching.degraded, isFalse);
      expect(result.matching.considered, 3);
      expect(result.matching.experts, hasLength(1));

      final RankedExpert expert = result.matching.experts.first;
      expect(expert.expertId, '1ebb9f31-4d90-4ace-bd4c-20c8ad30a971');
      expect(expert.name, 'Aarav Menon');
      expect(expert.score, closeTo(78.33, 0.0001));
      expect(expert.availableNow, isTrue);
      expect(expert.reasons, contains('covers all 1 skills needed'));
    });

    test('a missing matching block yields an empty list, not a crash', () {
      final Map<String, dynamic> payload = basePayload();
      payload.remove('matching');
      expect(IntakeResult.fromJson(payload).matching.experts, isEmpty);
    });

    test('an expert without an id is dropped', () {
      // A card with no id cannot be booked or opened; showing it is a dead end.
      final Map<String, dynamic> payload = basePayload();
      (payload['matching'] as Map<String, dynamic>)['experts'] = <Map<String, dynamic>>[
        <String, dynamic>{'name': 'No id'},
        <String, dynamic>{'expert_id': 'has-id', 'name': 'Has id'},
      ];

      final IntakeResult result = IntakeResult.fromJson(payload);
      expect(result.matching.experts, hasLength(1));
      expect(result.matching.experts.first.name, 'Has id');
    });

    test('an omitted intent does not fail the parse', () {
      final Map<String, dynamic> payload = basePayload();
      payload.remove('intent');
      expect(IntakeResult.fromJson(payload).intent, 'unclassified');
    });

    test('a null category is carried through, not stringified', () {
      final Map<String, dynamic> payload = basePayload();
      payload['category_key'] = null;
      expect(IntakeResult.fromJson(payload).categoryKey, isNull);
    });

    test('JSON numbers arriving as doubles still parse', () {
      final Map<String, dynamic> payload = basePayload();
      payload['confidence'] = 1;
      payload['observability'] = <String, dynamic>{
        'model': 'mock-1',
        'prompt_version': 'intake.v1',
        'latency_ms': 12.0,
        'tokens_in': 30.0,
        'tokens_out': 60.0,
      };

      final IntakeResult result = IntakeResult.fromJson(payload);
      expect(result.confidence, 1.0);
      expect(result.observability.latencyMs, 12);
      expect(result.observability.tokensIn, 30);
    });

    test('missing safety flags are not an emergency', () {
      final Map<String, dynamic> payload = basePayload();
      payload.remove('safety_flags');
      final IntakeResult result = IntakeResult.fromJson(payload);

      expect(result.safety.escalation, isNull);
      expect(result.safety.flags, isEmpty);
      expect(result.isEmergency, isFalse);
    });

    test('a nested safety block from the AI platform still parses', () {
      final Map<String, dynamic> payload = basePayload();
      payload.remove('safety_flags');
      payload['safety'] = <String, dynamic>{
        'flags': <String>['PII_DETECTED'],
        'escalation': null,
      };

      final IntakeResult result = IntakeResult.fromJson(payload);
      expect(result.safety.flags, contains('PII_DETECTED'));
      expect(result.isEmergency, isFalse);
    });
  });

  group('emergency escalation', () {
    // The backend answers `422 EMERGENCY_DETECTED`; the numbers live in
    // `error.details.escalation`, which the controller lifts into a result.
    Map<String, dynamic> errorDetails() => <String, dynamic>{
      'escalation': <String, dynamic>{
        'detected': true,
        'country_code': 'IN',
        'contacts': <Map<String, dynamic>>[
          <String, dynamic>{'service': 'Fire service', 'number': '101'},
          <String, dynamic>{'service': 'Ambulance', 'number': '108'},
        ],
        'message': 'This looks like an emergency.',
        'flow_halted': true,
      },
      'disclosure': 'ai_assistant',
    };

    test('the error envelope is turned into an emergency result', () {
      final IntakeEscalation escalation =
          IntakeEscalation.fromJson(errorDetails()['escalation'])!;

      final IntakeResult result = IntakeResult.emergency(
        escalation: escalation,
        disclosure: errorDetails()['disclosure'] as String,
      );

      expect(result.isEmergency, isTrue);
      expect(result.recommendedAction, 'EMERGENCY_GUIDANCE');
      expect(result.safety.flags, contains('EMERGENCY_DETECTED'));
      expect(result.safety.escalation!.flowHalted, isTrue);
      expect(result.safety.escalation!.contacts, hasLength(2));
      expect(result.safety.escalation!.contacts.first.service, 'Fire service');
      expect(result.safety.escalation!.contacts.first.number, '101');
      // The disclosure still travels with the error, so the UI never hard-codes it.
      expect(result.disclosure, 'ai_assistant');
    });

    test('a malformed escalation block does not halt the flow', () {
      // Failing open here is deliberate: refusing a legitimate consultation
      // because a field had the wrong type is worse than not showing a banner
      // the safety pipeline did not actually raise.
      expect(IntakeEscalation.fromJson('yes'), isNull);
      expect(IntakeEscalation.fromJson(null), isNull);

      final IntakeResult result = IntakeResult.fromJson(basePayload());
      expect(result.isEmergency, isFalse);
    });
  });

  group('clarifying questions', () {
    test('drops entries with no question text', () {
      final Map<String, dynamic> payload = basePayload();
      payload['clarifying_questions'] = <dynamic>[
        <String, dynamic>{'q': 'Which city?', 'type': 'FREE_TEXT', 'options': <String>[]},
        <String, dynamic>{'type': 'FREE_TEXT', 'options': <String>[]},
        'not-an-object',
      ];

      expect(IntakeResult.fromJson(payload).clarifyingQuestions, <String>['Which city?']);
    });
  });
}
