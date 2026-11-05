/// API client.
///
/// Three behaviours worth noting, each tied to a non-negotiable:
///
/// 1. **Idempotency keys** are attached to every money-touching request. A retry
///    after an app kill must not double-charge.
/// 2. **Auth tokens** live in secure storage, never in shared preferences.
/// 3. **Errors** surface the stable `code` from the API, not the message. The
///    UI branches on codes, which are part of the contract.
library;

import 'package:dio/dio.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:uuid/uuid.dart';

class ApiException implements Exception {
  const ApiException({
    required this.code,
    required this.message,
    this.details = const {},
    this.statusCode,
  });

  /// Stable API error code. Branch on this, never on `message`.
  final String code;
  final String message;
  final Map<String, dynamic> details;
  final int? statusCode;

  bool get isRetryable =>
      code == 'UPSTREAM_TIMEOUT' ||
      code == 'SERVICE_UNAVAILABLE' ||
      code == 'UPSTREAM_PROVIDER_ERROR';

  @override
  String toString() => 'ApiException($code${statusCode != null ? ', $statusCode' : ''})';
}

class ApiClient {
  ApiClient({required this.baseUrl, required FlutterSecureStorage secureStorage, Dio? dio})
    : _secureStorage = secureStorage,
      _dio =
          dio ??
          Dio(
            BaseOptions(
              baseUrl: baseUrl,
              connectTimeout: const Duration(seconds: 15),
              receiveTimeout: const Duration(seconds: 30),
              // Let non-2xx through to the interceptor rather than throwing on
              // every response.
              validateStatus: (status) => status != null && status < 600,
            ),
          ) {
    _dio.interceptors.add(
      InterceptorsWrapper(
        onRequest: (options, handler) async {
          final token = await _readAccessToken();
          if (token != null) {
            options.headers['Authorization'] = 'Bearer $token';
          }

          // Every request carries a correlation id so a client-side report can be
          // traced through the backend and into the AI platform.
          options.headers['X-Request-Id'] = _uuid.v4();

          // Non-negotiable rule 3: a retried money request must not double-charge.
          if (_requiresIdempotencyKey(options.method, options.path) &&
              options.headers['Idempotency-Key'] == null) {
            options.headers['Idempotency-Key'] = _uuid.v4();
          }

          handler.next(options);
        },
        onError: (error, handler) async {
          // Retry once after a refresh. The retry flag stops this becoming a
          // loop: a rejected refresh token would otherwise re-enter onError
          // forever and drain the battery.
          final options = error.requestOptions;
          final isRefreshCall = options.path.contains('/auth/refresh');
          final alreadyRetried = options.extra['popelry_retried'] == true;

          if (error.response?.statusCode == 401 &&
              !isRefreshCall &&
              !alreadyRetried) {
            final refreshed = await _refreshToken();
            if (refreshed) {
              options.extra['popelry_retried'] = true;
              options.headers['Authorization'] =
                  'Bearer ${await _readAccessToken()}';
              handler.resolve(await _dio.fetch(options));
              return;
            }
          }
          handler.next(error);
        },
      ),
    );
  }

  final String baseUrl;
  final FlutterSecureStorage _secureStorage;
  final Dio _dio;
  static final _uuid = const Uuid();

  static const _accessTokenKey = 'access_token';
  static const _refreshTokenKey = 'refresh_token';

  /// Money-touching endpoints. A retry on any of these without a stable
  /// idempotency key is a double charge waiting to happen.
  bool _requiresIdempotencyKey(String method, String path) {
    if (method.toUpperCase() != 'POST') return false;
    return path.contains('/payments') ||
        path.contains('/bookings') ||
        path.contains('/refunds');
  }

  Future<String?> _readAccessToken() =>
      _secureStorage.read(key: _accessTokenKey);

  Future<void> _storeTokens({
    required String accessToken,
    required String refreshToken,
  }) async {
    await _secureStorage.write(key: _accessTokenKey, value: accessToken);
    // Refresh tokens rotate on every use, so both are replaced together.
    await _secureStorage.write(key: _refreshTokenKey, value: refreshToken);
  }

  Future<bool> _refreshToken() async {
    final refreshToken = await _secureStorage.read(key: _refreshTokenKey);
    if (refreshToken == null) return false;

    try {
      final response = await _dio.post<Map<String, dynamic>>(
        '/v1/auth/refresh',
        data: {'refresh_token': refreshToken},
      );
      final data = response.data;
      if (response.statusCode == 200 && data != null) {
        await _storeTokens(
          accessToken: data['access_token'] as String,
          refreshToken: data['refresh_token'] as String,
        );
        return true;
      }
      // REFRESH_TOKEN_REUSE means the family is revoked. Clear locally and force
      // re-authentication rather than looping.
      if (data?['error']?['code'] == 'REFRESH_TOKEN_REUSE') {
        await clearSession();
      }
      return false;
    } on DioException {
      return false;
    }
  }

  Future<Map<String, dynamic>> get(String path, {Map<String, dynamic>? query}) async {
    final response = await _dio.get<Map<String, dynamic>>(
      path,
      queryParameters: query,
    );
    return _unwrap(response);
  }

  /// A list-returning GET.
  ///
  /// `get` unwraps `data` as a map, which is wrong for endpoints whose `data` is
  /// a JSON array — the cast would throw on a perfectly valid response. Kept
  /// separate rather than loosening `get` so the map path keeps its type.
  Future<List<Map<String, dynamic>>> getList(
    String path, {
    Map<String, dynamic>? query,
  }) async {
    final response = await _dio.get<dynamic>(path, queryParameters: query);
    return _unwrapList(response);
  }

  List<Map<String, dynamic>> _unwrapList(Response<dynamic> response) {
    final status = response.statusCode ?? 0;
    final body = response.data;

    if (status >= 200 && status < 300) {
      final data = body is Map<String, dynamic> ? body['data'] : body;
      if (data is List) {
        return data.whereType<Map<String, dynamic>>().toList(growable: false);
      }
      return const <Map<String, dynamic>>[];
    }

    final envelope = body is Map<String, dynamic> ? body : const <String, dynamic>{};
    final error = envelope['error'] as Map<String, dynamic>?;
    throw ApiException(
      code: error?['code'] as String? ?? 'INTERNAL_ERROR',
      message: error?['message'] as String? ?? 'Request failed',
      details: (error?['details'] as Map<String, dynamic>?) ?? const {},
      statusCode: status,
    );
  }

  Future<Map<String, dynamic>> post(
    String path, {
    Object? body,
    String? idempotencyKey,
  }) async {
    final response = await _dio.post<Map<String, dynamic>>(
      path,
      data: body,
      options: idempotencyKey != null
          ? Options(headers: {'Idempotency-Key': idempotencyKey})
          : null,
    );
    return _unwrap(response);
  }

  Map<String, dynamic> _unwrap(Response<Map<String, dynamic>> response) {
    final status = response.statusCode ?? 0;
    final body = response.data ?? const <String, dynamic>{};

    if (status >= 200 && status < 300) {
      return body['data'] as Map<String, dynamic>? ?? body;
    }

    final error = body['error'] as Map<String, dynamic>?;
    throw ApiException(
      code: error?['code'] as String? ?? 'INTERNAL_ERROR',
      message: error?['message'] as String? ?? 'Request failed',
      details: (error?['details'] as Map<String, dynamic>?) ?? const {},
      statusCode: status,
    );
  }

  Future<void> clearSession() async {
    await _secureStorage.delete(key: _accessTokenKey);
    await _secureStorage.delete(key: _refreshTokenKey);
  }

  /// Seeds a local development token into secure storage.
  ///
  /// This exists for the config-gated dev auth seam only: the app has no sign-in
  /// yet, and the authenticated privacy endpoints cannot be exercised without a
  /// token. It is called only when `AppConfig.hasDevAuth` is true, which is false
  /// in every build that did not explicitly pass one. Once real sign-in lands,
  /// this method is deleted and the token arrives through the refresh flow.
  Future<void> seedDevelopmentToken(String token) async {
    final trimmed = token.trim();
    if (trimmed.isEmpty) return;
    await _secureStorage.write(key: _accessTokenKey, value: trimmed);
  }
}
