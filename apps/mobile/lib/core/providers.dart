import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:popelry/core/api_client.dart';
import 'package:popelry/core/config.dart';

/// Core providers shared by every feature.
///
/// The API client lives here rather than inside the intake feature because it is
/// not intake's: any feature that talks to the backend needs the *same*
/// instance. It owns the refresh-token interceptor, and two instances would
/// refresh independently and rotate the same token twice — which the backend
/// reads as reuse and revokes, logging the user out. A single provider is what
/// makes "one client per app run" true rather than aspirational.

/// Secure storage, as one instance. Tokens live here and never in shared
/// preferences.
final secureStorageProvider = Provider<FlutterSecureStorage>(
  (ref) => const FlutterSecureStorage(),
);

/// The API client. One instance per app run — see the file note above.
final apiClientProvider = Provider<ApiClient>(
  (ref) => ApiClient(
    baseUrl: AppConfig.local.apiBaseUrl,
    secureStorage: ref.watch(secureStorageProvider),
  ),
);
