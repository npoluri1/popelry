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
