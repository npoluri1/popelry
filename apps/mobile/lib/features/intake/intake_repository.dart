import 'package:popelry/core/api_client.dart';
import 'package:popelry/features/intake/intake_models.dart';

/// Intake calls.
///
/// Goes through the **Java backend** (`POST /v1/intake`), never straight to the
/// AI platform. The backend is what resolves the classification against the live
/// catalogue, fetches the candidate pool from our own database, ranks it, and
/// returns the ranked, explained expert list. Calling the AI platform directly
/// classifies a request and returns nothing to act on.
///
/// The emergency numbers are no longer sent from here. They used to be a constant
/// in this file, which meant a wrong ambulance number could be shipped by a
/// front-end diff from someone with no reason to know better; the backend now
/// sources them from `country_config`, so this client cannot get them wrong
/// because it no longer holds them.
class IntakeRepository {
  const IntakeRepository({required ApiClient client, String countryCode = 'SG'})
    : _client = client,
      _countryCode = countryCode;

  final ApiClient _client;
  final String _countryCode;

  Future<IntakeResult> intake({
    required String text,
    required String locale,
  }) async {
    // ApiClient attaches the auth header when a token exists and unwraps the
    // error envelope into a typed ApiException on failure, so a status code is
    // never handled here.
    final body = await _client.post(
      '/v1/intake',
      body: <String, Object?>{
        'text': text,
        'locale': locale,
        'country_code': _countryCode,
      },
    );

    return IntakeResult.fromJson(body);
  }
}
