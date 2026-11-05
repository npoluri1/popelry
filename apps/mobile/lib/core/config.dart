/// Runtime configuration.
///
/// Values arrive through `--dart-define`, never from a checked-in file. The
/// default here is a local development host and nothing else: a default that
/// pointed at staging would mean a debug build silently writes to a shared
/// environment.
library;

class AppConfig {
  const AppConfig({required this.apiBaseUrl, required this.environment});

  /// Base URL of the API surface. Override with
  /// `--dart-define=API_BASE_URL=http://192.168.1.20:8080`.
  ///
  /// This is the **Java backend**, not the AI platform. It used to default to
  /// port 8000, which is the AI platform — a client-only service that is
  /// internal by design and serves none of the paths this app calls
  /// (`/v1/experts/...`, `/v1/pricing/...`, `/v1/auth/...`). Pointing here at
  /// :8000 meant every one of those calls went to a service that has no such
  /// route, and intake reached past the backend into the AI platform, so no
  /// candidate pool was ever built and no expert was ever ranked.
  final String apiBaseUrl;

  /// `local`, `staging` or `production`. Gates dev-only affordances.
  final String environment;

  bool get isLocal => environment == 'local';

  /// The address a host machine's `localhost` has from inside each target.
  ///
  /// This is the single most common reason a first mobile build "cannot reach
  /// the server", so the three cases are written down rather than left to
  /// memory:
  ///   * Android emulator — the host is `10.0.2.2`, not `127.0.0.1`, which is
  ///     the emulator itself.
  ///   * iOS simulator — shares the host network, so `localhost` works.
  ///   * physical device — neither; it needs the developer machine's LAN IP,
  ///     passed with `--dart-define`.
  static const String _localDefault = String.fromEnvironment(
    'API_BASE_URL',
    defaultValue: 'http://10.0.2.2:8080',
  );

  static const AppConfig local = AppConfig(
    apiBaseUrl: _localDefault,
    environment: String.fromEnvironment('ENVIRONMENT', defaultValue: 'local'),
  );

  /// Local development bearer token for the authenticated privacy seams.
  ///
  /// There is no sign-in in this app yet, so `/v1/privacy/export` and
  /// `/v1/privacy/erase` — which act on the caller's verified identity and nothing
  /// else — cannot be authorised without one. A developer running the backend with
  /// its dev-token seam enabled passes one with `--dart-define=DEV_TOKEN=...`;
  /// otherwise the privacy screen says so rather than offering a button that can
  /// only fail.
  static const String devToken = String.fromEnvironment('DEV_TOKEN');

  /// True only when a development token is configured, the same honesty the web
  /// app's `devAuthEnabled()` gate applies.
  bool get hasDevAuth => devToken.trim().isNotEmpty;
}
