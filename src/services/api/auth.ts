import type { AuthUser, Session } from '@/services/auth/session';

import { apiFetch } from './client';

/**
 * The three account calls. Sign-in and sign-up are the only requests the proxy
 * answers without a token; everything else carries one.
 */

type AuthResponse = { token: string; expiresAt: number | null; user: AuthUser };

function toSession(response: AuthResponse): Session {
  return { token: response.token, user: response.user, expiresAt: response.expiresAt };
}

export async function loginRequest(email: string, password: string): Promise<Session> {
  const response = await apiFetch<AuthResponse>('/v1/auth/login', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });

  return toSession(response);
}

export async function registerRequest(email: string, password: string): Promise<Session> {
  const response = await apiFetch<AuthResponse>('/v1/auth/register', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });

  return toSession(response);
}

/** Confirms the stored token still belongs to an account. */
export async function meRequest(): Promise<AuthUser> {
  const response = await apiFetch<{ user: AuthUser }>('/v1/auth/me', { method: 'GET' });
  return response.user;
}
