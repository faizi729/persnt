import { isDevice } from 'expo-device';
import { Platform } from 'react-native';

import { env, devLog, devWarn } from '@/lib/env';
import { getAccessToken, notifyUnauthorized } from '@/services/auth/session';
import type { ApiErrorPayload } from '@/types';

/**
 * Every failure from the proxy is normalised into this one class so screens can
 * branch on `code` and always have a sentence to show the user.
 */
export class ApiError extends Error {
  readonly code: string;
  readonly status: number;
  readonly requestId?: string;
  /** True when retrying the same request may work. */
  readonly retryable: boolean;
  /**
   * The underlying failure, when there is one (for example a serialisation
   * error that never reached the network). Kept out of `message` because that
   * is shown to the user, but surfaced in the development warning.
   */
  readonly cause?: string;

  constructor(
    message: string,
    options: { code: string; status: number; requestId?: string; retryable?: boolean; cause?: string },
  ) {
    super(message);
    this.name = 'ApiError';
    this.code = options.code;
    this.status = options.status;
    this.requestId = options.requestId;
    this.retryable = options.retryable ?? false;
    this.cause = options.cause;
  }
}

export function isApiError(error: unknown): error is ApiError {
  return error instanceof ApiError;
}

/** A message that is safe and useful to show in a toast or an inline banner. */
export function describeError(error: unknown): string {
  if (isApiError(error)) return error.message;
  if (error instanceof Error && error.message) return error.message;
  return 'Something went wrong. Please try again.';
}

type ApiFetchOptions = {
  method?: 'GET' | 'POST';
  body?: FormData | string;
  /**
   * Builds a brand new body for each attempt. A FormData can only be sent once,
   * so an upload that might be retried against a second address must pass this
   * instead of `body` — otherwise the retry fails before it leaves the device.
   */
  bodyFactory?: () => FormData | string;
  headers?: Record<string, string>;
  timeoutMs?: number;
  signal?: AbortSignal;
};

/** Remembered after a successful call, so later requests skip the dead address. */
let resolvedBaseUrl: string | null = null;
/**
 * An Android emulator reaches its host computer at `10.0.2.2`: the emulator maps
 * that address onto the host's loopback, so it needs no Wi-Fi IP, no firewall
 * rule and no `adb reverse` tunnel. A real phone has no such alias, so it uses
 * the address the JS bundle was served from (see `env.apiBaseUrl`).
 *
 * Only Android emulators get the alias — iOS simulators and the browser share
 * the host's network stack already.
 */
function baseUrlCandidates(): string[] {
  if (resolvedBaseUrl) return [resolvedBaseUrl];

  const primary = env.apiBaseUrl;
  if (Platform.OS !== 'android' || isDevice) return [primary];

  const alias = `http://10.0.2.2:${env.apiPort}`;
  return alias === primary ? [primary] : [alias, primary];
}

function unreachableMessage(): string {
  const hint =
    Platform.OS === 'android'
      ? 'Start it with “npm run server:dev”. On a real phone, also set HOST=0.0.0.0 in server/.env.'
      : 'Start it with “npm run server:dev”.';

  return `Cannot reach the Plans server at ${env.apiBaseUrl}. ${hint}`;
}

export async function apiFetch<T>(path: string, options: ApiFetchOptions = {}): Promise<T> {
  const candidates = baseUrlCandidates();
  let firstNetworkError: ApiError | null = null;

  for (const baseUrl of candidates) {
    try {
      const result = await sendOnce<T>(baseUrl, path, options);
      resolvedBaseUrl = baseUrl;
      return result;
    } catch (error) {
      if (isApiError(error) && error.code === 'network') {
        firstNetworkError ??= error;
        devWarn('network request failed', {
          url: `${baseUrl}${path}`,
          cause: error.cause,
          error,
          tried: candidates,
          tip: 'If you just changed .env, restart the bundler with `npx expo start --clear`.',
        });
        continue;
      }
      throw error;
    }
  }

  // Report the configured address, not whichever fallback happened to be last.
  throw firstNetworkError ?? new ApiError(unreachableMessage(), { code: 'network', status: 0, retryable: true });
}

/** A log-safe description of a body — never the audio itself. */
function describeBody(body: FormData | string | undefined): string {
  if (typeof body === 'string') return `json (${body.length} chars)`;
  if (body) return 'multipart/form-data';
  return 'empty';
}

async function sendOnce<T>(baseUrl: string, path: string, options: ApiFetchOptions): Promise<T> {
  const timeoutMs = options.timeoutMs ?? env.apiTimeoutMs;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const onOuterAbort = () => controller.abort();
  options.signal?.addEventListener('abort', onOuterAbort, { once: true });

  const method = options.method ?? 'POST';
  const url = `${baseUrl}${path}`;

  try {
    const body = options.bodyFactory ? options.bodyFactory() : options.body;
    const startedAt = Date.now();
    // Read from memory in the common case: the token is cached after the first call.
    const token = await getAccessToken();

    devLog('api → request', {
      method,
      url,
      body: describeBody(body),
      auth: token ? 'token' : 'none',
      appKey: env.apiKey ? 'sent' : 'none',
    });

    const response = await fetch(url, {
      method,
      headers: {
        accept: 'application/json',
        ...(token ? { authorization: `Bearer ${token}` } : {}),
        ...(env.apiKey ? { 'x-plans-key': env.apiKey } : {}),
        ...options.headers,
      },
      body,
      signal: controller.signal,
    });

    devLog('api ← response', {
      method,
      url,
      status: response.status,
      ms: Date.now() - startedAt,
      requestId: response.headers.get('x-request-id') ?? undefined,
    });

    if (response.status === 401 && token) {
      // The token we sent was rejected: the account was deleted or the server's
      // signing secret changed. Tell the session layer so the UI can sign out
      // instead of every screen failing one by one.
      devWarn('api: the server rejected the stored token — signing out');
      notifyUnauthorized();
    }

    if (!response.ok) {
      throw await toApiError(response);
    }

    return (await response.json()) as T;
  } catch (error) {
    if (error instanceof ApiError) throw error;

    if (controller.signal.aborted || (error instanceof Error && error.name === 'AbortError')) {
      // `expo/fetch` rejects an aborted request with a plain `Error: fetch
      // failed: Fetch request has been canceled`, whose name is *not*
      // AbortError. Trusting the controller instead of the error name keeps a
      // timeout from being reported as "cannot reach the server".
      const cancelled = options.signal?.aborted === true;
      throw new ApiError(
        cancelled ? 'Cancelled.' : 'The server took too long to answer. Check your connection and try again.',
        { code: cancelled ? 'cancelled' : 'timeout', status: 0, retryable: !cancelled },
      );
    }

    throw new ApiError(unreachableMessage(), {
      code: 'network',
      status: 0,
      retryable: true,
      // Without this the log says "network" for every kind of failure, including
      // ones that never opened a socket (a bad FormData part, for instance).
      cause: error instanceof Error ? error.message : String(error),
    });
  } finally {
    clearTimeout(timer);
    options.signal?.removeEventListener('abort', onOuterAbort);
  }
}

async function toApiError(response: Response): Promise<ApiError> {
  let payload: ApiErrorPayload | null = null;
  try {
    payload = (await response.json()) as ApiErrorPayload;
  } catch {
    payload = null;
  }

  const code = payload?.error?.code ?? `http_${response.status}`;
  const message =
    payload?.error?.message ??
    (response.status >= 500 ? 'The server had a problem. Please try again.' : 'That request was rejected.');

  return new ApiError(message, {
    code,
    status: response.status,
    requestId: payload?.error?.requestId,
    retryable: response.status === 429 || response.status >= 500,
  });
}
