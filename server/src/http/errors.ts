/**
 * Every failure that reaches the client uses this shape, so the app can show a
 * human message and a stable `code` for analytics/localisation.
 */
export type ApiErrorBody = {
  error: {
    code: string;
    message: string;
    requestId?: string;
    details?: unknown;
  };
};

export class AppError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details?: unknown;

  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message);
    this.name = 'AppError';
    this.status = status;
    this.code = code;
    this.details = details;
  }

  static badRequest(code: string, message: string, details?: unknown) {
    return new AppError(400, code, message, details);
  }

  static unauthorized(message = 'Missing or invalid credentials.') {
    return new AppError(401, 'unauthorized', message);
  }

  static notFound(message = 'Not found.') {
    return new AppError(404, 'not_found', message);
  }

  static payloadTooLarge(message = 'That audio is too long.') {
    return new AppError(413, 'payload_too_large', message);
  }

  static tooManyRequests(message = 'Too many requests — please slow down.') {
    return new AppError(429, 'rate_limited', message);
  }

  static upstream(status: number, code: string, message: string, details?: unknown) {
    return new AppError(status, code, message, details);
  }

  static internal(message = 'Something went wrong on our side.') {
    return new AppError(500, 'internal_error', message);
  }
}

export function createErrorBody(error: AppError, requestId?: string): ApiErrorBody {
  return {
    error: {
      code: error.code,
      message: error.message,
      ...(requestId ? { requestId } : {}),
      ...(error.details === undefined ? {} : { details: error.details }),
    },
  };
}
