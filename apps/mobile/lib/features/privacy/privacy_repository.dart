import 'package:popelry/core/api_client.dart';

class PrivacyRepository {
  final ApiClient api;

  PrivacyRepository(this.api);

  /// Requests a data export for the current user.
  Future<Map<String, dynamic>> requestExport() async {
    return await api.post('/v1/privacy/export', body: {});
  }

  /// Requests account erasure (Right to be Forgotten).
  ///
  /// Returns the backend's `ErasureView`: `{ request_id, user_id, already_erased }`.
  /// `already_erased` is reported rather than treated as a failure — a subject who
  /// presses the button twice has succeeded twice.
  Future<Map<String, dynamic>> requestErasure(String reason) async {
    return await api.post('/v1/privacy/erase', body: {'reason': reason});
  }
}
