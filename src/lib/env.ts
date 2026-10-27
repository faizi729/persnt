/**
 * Public runtime configuration.
 *
 * `EXPO_PUBLIC_*` values are INLINED into the bundle at build time, so every
 * variable has to be read with a literal key — a computed `process.env[name]`
 * would be inlined as `undefined`. Never add a secret to this file: the Sarvam
 * key belongs to `server/.env` only.
 */

import Constants from 'expo-constants';

function text(value: string | undefined, fallback: string): string {
  return typeof value === 'string' && value.trim() ? value.trim() : fallback;
}

function toNumber(value: string | undefined, fallback: number): number {
  const raw = text(value, '');
  // `Number('')` is 0, which is finite — without this guard a missing variable
  // would silently become 0 instead of the intended default.
  if (!raw) return fallback;

  const parsed = Number(raw);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function toBoolean(value: string | undefined, fallback: boolean): boolean {
  const raw = text(value, '').toLowerCase();
  if (!raw) return fallback;
  return raw === 'true' || raw === '1' || raw === 'yes';
}

/** The proxy's port. Mirrors `PORT` in `server/.env`. */
const defaultApiPort = 8787;

/**
 * The proxy runs on the same machine as Metro, so the address the JS bundle was
 * served from is the address to call. Expo publishes that address as `hostUri`
 * (`192.168.1.9:8082`, or `localhost:8082` when started with `--localhost`), so
 * nothing has to be copied into `.env` and `adb reverse` is never needed.
 *
 * It only exists while a dev server is attached; a store build has no bundle
 * host and falls back to the explicit value or `localhost`.
 */
function devServerHost(): string | null {
  const hostUri = Constants.expoConfig?.hostUri;
  if (!hostUri) return null;

  try {
    // `hostUri` carries no scheme, which `URL` requires.
    const { hostname } = new URL(hostUri.includes('://') ? hostUri : `http://${hostUri}`);
    return hostname || null;
  } catch {
    return null;
  }
}

function portFromUrl(url: string): number {
  const match = /^[a-z][a-z\d+.-]*:\/\/[^/:]+:(\d+)/i.exec(url);
  const port = match ? Number(match[1]) : Number.NaN;
  return Number.isFinite(port) ? port : defaultApiPort;
}

/**
 * `EXPO_PUBLIC_API_BASE_URL` wins when set, so a staging or production server
 * can be pinned from the build environment. Left empty, the app follows the
 * dev server — which is what makes emulators, simulators, the browser and a
 * phone on the same Wi-Fi all work without edits.
 */
function resolveApiBaseUrl(): string {
  const explicit = text(process.env.EXPO_PUBLIC_API_BASE_URL, '');
  if (explicit) return explicit.replace(/\/+$/, '');

  const host = devServerHost();
  return `http://${host ?? 'localhost'}:${defaultApiPort}`;
}

const apiBaseUrl = resolveApiBaseUrl();

export const env = {
  apiBaseUrl,
  /** Port of `apiBaseUrl`, so an Android emulator can retry on `10.0.2.2`. */
  apiPort: portFromUrl(apiBaseUrl),
  apiKey: text(process.env.EXPO_PUBLIC_API_KEY, ''),
  apiTimeoutMs: Math.max(5_000, toNumber(process.env.EXPO_PUBLIC_API_TIMEOUT_MS, 45_000)),
  appEnv: text(process.env.EXPO_PUBLIC_APP_ENV, 'development'),

  freeDailyAiEntries: toNumber(process.env.EXPO_PUBLIC_FREE_DAILY_AI_ENTRIES, 5),
  proDailyAiEntries: toNumber(process.env.EXPO_PUBLIC_PRO_DAILY_AI_ENTRIES, 20),
  proPriceMonthlyInr: toNumber(process.env.EXPO_PUBLIC_PRO_PRICE_MONTHLY_INR, 59),
  proPriceYearlyInr: toNumber(process.env.EXPO_PUBLIC_PRO_PRICE_YEARLY_INR, 499),
  /**
   * Plans is free while the product is being finished: no daily cap, no prices,
   * no upgrade prompts. Every screen that mentions a plan checks this flag, and
   * the metering code stays intact underneath, so billing can be switched on
   * again by setting EXPO_PUBLIC_PAYWALL_ENABLED=true.
   */
  paywallEnabled: toBoolean(process.env.EXPO_PUBLIC_PAYWALL_ENABLED, false),

  defaultLeadMinutes: toNumber(process.env.EXPO_PUBLIC_DEFAULT_LEAD_MINUTES, 30),
  checkInDelayMinutes: toNumber(process.env.EXPO_PUBLIC_CHECKIN_DELAY_MINUTES, 15),
  digestHour: toNumber(process.env.EXPO_PUBLIC_DIGEST_HOUR, 8),
  bundleSameHour: toBoolean(process.env.EXPO_PUBLIC_BUNDLE_SAME_HOUR, true),
  alarmsSupported: toBoolean(process.env.EXPO_PUBLIC_ALARMS_SUPPORTED, true),
} as const;

export const isDev = env.appEnv !== 'production';

/**
 * Loud in development, silent in production. Used for recoverable problems
 * (a denied permission, a failed calendar write) so a reminder never fails
 * without a single line of explanation in the logs.
 */
export function devWarn(message: string, ...args: unknown[]) {
  if (!isDev) return;
  console.warn(`[plans] ${message}`, ...args);
}

/**
 * Breadcrumbs for the AI pipeline (record → upload → Sarvam → result), kept
 * separate from `devWarn` because these are not problems: they go to the normal
 * console instead of raising a yellow box. Development only.
 */
export function devLog(message: string, ...args: unknown[]) {
  if (!isDev) return;
  console.log(`[plans] ${message}`, ...args);
}
