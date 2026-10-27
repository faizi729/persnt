import { env } from '../env';
import { AppError } from '../http/errors';
import { logger } from '../logger';

/** Shape of Sarvam's error envelope: `{ error: { message, code, request_id } }`. */
type SarvamErrorEnvelope = {
  error?: { message?: string; code?: string; request_id?: string };
};

function describeUpstreamBody(body: unknown): { code: string; message: string } {
  if (body && typeof body === 'object') {
    const envelope = body as SarvamErrorEnvelope;
    if (envelope.error?.message) {
      return { code: envelope.error.code ?? 'sarvam_error', message: envelope.error.message };
    }
    const detail = (body as { detail?: unknown }).detail;
    if (typeof detail === 'string') return { code: 'sarvam_error', message: detail };
  }
  return { code: 'sarvam_error', message: 'Sarvam rejected the request.' };
}

async function toUpstreamError(response: Response): Promise<AppError> {
  let body: unknown = null;
  try {
    body = await response.json();
  } catch {
    body = null;
  }

  const { code, message } = describeUpstreamBody(body);

  // Surface the status the app should react to, never the raw upstream status,
  // so the client only has to understand plans's own contract.
  if (response.status === 401 || response.status === 403) {
    return AppError.upstream(502, 'sarvam_auth', 'The AI service key is invalid or expired.');
  }
  if (response.status === 429) {
    return AppError.upstream(429, 'ai_busy', 'The AI service is busy. Please try again in a moment.');
  }
  if (response.status >= 500) {
    return AppError.upstream(503, 'ai_unavailable', 'The AI service is temporarily unavailable.');
  }
  if (response.status === 422 || response.status === 400) {
    return AppError.badRequest('ai_rejected_input', message);
  }

  return AppError.upstream(502, code, message);
}

type FetchOptions = {
  path: string;
  method?: 'GET' | 'POST';
  body?: FormData | string;
  headers?: Record<string, string>;
  timeoutMs: number;
  signal?: AbortSignal;
};

/**
 * Single door to api.sarvam.ai. Handles the auth header, timeouts, retries for
 * transient failures and normalises every upstream failure into an AppError.
 */
export async function sarvamFetch<T>(options: FetchOptions): Promise<T> {
  const url = `${env.SARVAM_BASE_URL.replace(/\/+$/, '')}${options.path}`;
  const attempts = 2;

  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), options.timeoutMs);
    const onOuterAbort = () => controller.abort();
    options.signal?.addEventListener('abort', onOuterAbort, { once: true });

    const method = options.method ?? 'POST';
    const startedAt = Date.now();

    try {
      logger.info('sarvam http → request', {
        method,
        url,
        attempt,
        timeoutMs: options.timeoutMs,
        body: options.body instanceof FormData ? 'multipart/form-data' : 'json',
      });

      const response = await fetch(url, {
        method,
        headers: {
          'api-subscription-key': env.SARVAM_API_KEY,
          ...options.headers,
        },
        body: options.body,
        signal: controller.signal,
      });

      logger.info('sarvam http ← response', {
        url,
        status: response.status,
        ok: response.ok,
        attempt,
        ms: Date.now() - startedAt,
      });

      if (!response.ok) {
        const error = await toUpstreamError(response);
        const retryable = response.status === 429 || response.status >= 500;
        logger.warn('sarvam http rejected', {
          url,
          status: response.status,
          code: error.code,
          message: error.message,
          attempt,
          retryable,
        });
        if (retryable && attempt < attempts) {
          await delay(350 * attempt);
          continue;
        }
        throw error;
      }

      return (await response.json()) as T;
    } catch (error) {
      if (error instanceof AppError) {
        if (error.status === 503 || error.status === 429) {
          if (attempt < attempts) {
            await delay(350 * attempt);
            continue;
          }
        }
        throw error;
      }

      const aborted = error instanceof Error && error.name === 'AbortError';
      if (aborted && options.signal?.aborted) {
        logger.warn('sarvam http cancelled by the app', { url, attempt, ms: Date.now() - startedAt });
        throw AppError.upstream(499, 'client_closed', 'The request was cancelled.');
      }
      if (aborted) {
        logger.warn('sarvam http timed out', {
          url,
          attempt,
          timeoutMs: options.timeoutMs,
          ms: Date.now() - startedAt,
        });
        throw AppError.upstream(504, 'ai_timeout', 'The AI service took too long to respond.');
      }
      logger.warn('sarvam http failed', { url, attempt, ms: Date.now() - startedAt, error });
      if (attempt < attempts) {
        await delay(350 * attempt);
        continue;
      }
      throw AppError.upstream(502, 'ai_unreachable', 'Could not reach the AI service.');
    } finally {
      clearTimeout(timeout);
      options.signal?.removeEventListener('abort', onOuterAbort);
    }
  }

  throw AppError.upstream(502, 'ai_unreachable', 'Could not reach the AI service.');
}

function delay(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
