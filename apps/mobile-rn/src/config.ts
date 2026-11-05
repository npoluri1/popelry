/**
 * Runtime configuration.
 *
 * `EXPO_PUBLIC_*` variables are inlined at bundle time by Expo, which is why
 * they are read here rather than from a config file. The default is a local
 * development host and nothing else: a default pointing at staging would mean a
 * debug build silently writes to a shared environment.
 *
 * Which host is correct depends on where the app is running, and this is the
 * single most common reason a first run "cannot reach the server":
 *   - web (`npm run web`) and iOS simulator — `http://localhost:8080`
 *   - Android emulator — the host is `http://10.0.2.2:8080`, not localhost
 *   - physical device — the developer machine's LAN IP, e.g.
 *     `EXPO_PUBLIC_API_BASE_URL=http://192.168.1.20:8080 npm start`
 *
 * The port is 8080, the Java backend, not 8000, the AI platform. This client
 * used to call the AI service directly because the backend had no intake
 * endpoint; now that it does, the backend is the upstream, and it is the only
 * one of the two that can return a ranked expert.
 */
export const API_BASE_URL = process.env.EXPO_PUBLIC_API_BASE_URL ?? 'http://localhost:8080';

/**
 * Market.
 *
 * India, matching the web app's demo market and the FSD's primary launch market.
 * This used to default to Singapore, which put Singapore dollars in front of the
 * audience the product is aimed at. It comes from `country_config` and the
 * visitor's selection once the country selector exists.
 */
export const COUNTRY_CODE = process.env.EXPO_PUBLIC_COUNTRY_CODE ?? 'IN';

/**
 * Local development bearer token for the authenticated privacy seams.
 *
 * There is no sign-in in this app yet, so `/v1/privacy/export` and `/v1/privacy/erase`
 * — which act on the caller's verified identity and nothing else — cannot be
 * authorised without one. A developer running the backend with its dev-token seam
 * enabled pastes a token here; otherwise `privacyEnabled()` is false and the screen
 * says so rather than firing a request that can only 401.
 */
export const DEV_TOKEN = process.env.EXPO_PUBLIC_DEV_TOKEN ?? '';

/**
 * The realtime gateway (Stage 6).
 *
 * The socket is opened with the caller's own access token: the gateway verifies
 * it against the backend's JWKS (`/.well-known/jwks.json`), so there is no
 * separate socket credential to mint or store. Empty means live delivery is off
 * for this build — a degradation the conversation surface states out loud, not
 * an error, because REST still carries the messages.
 */
export const REALTIME_WS_URL = process.env.EXPO_PUBLIC_REALTIME_WS_URL ?? '';

/**
 * The AI platform (item M6 — the option screens).
 *
 * Horoscope and kundli are computed there and only there: the Java backend has
 * no astrology endpoint, so there is no server-side proxy for this app to use
 * the way the web app has. That makes this the one client that talks to the
 * internal service directly, which is why it is a separate variable from
 * `API_BASE_URL` — the two run on different ports (8080 vs 8000) and are often
 * started independently in the Docker-free mode.
 *
 * The endpoints are deterministic arithmetic with no provider call, so nothing
 * here is secret and nothing here is billed. `EXPO_PUBLIC_AI_PLATFORM_URL`
 * exists only so an emulator or a device can reach it.
 */
export const AI_PLATFORM_URL = process.env.EXPO_PUBLIC_AI_PLATFORM_URL ?? 'http://localhost:8000';
