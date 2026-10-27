import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

import { devWarn } from '@/lib/env';

/**
 * The signed-in session, kept in the platform keychain.
 *
 * One JSON blob under one key, so reading it is a single call and there is no
 * state where a token exists without its user (or the reverse). The token itself
 * never expires in practice — see `JWT_TTL_DAYS` on the server — which is why the
 * app treats a stored session as a signed-in user and only asks the server again
 * in the background.
 */

export type AuthUser = { id: string; email: string; createdAt: number };

export type Session = {
  token: string;
  user: AuthUser;
  /** Epoch ms, or null when the server issued a token with no expiry. */
  expiresAt: number | null;
};

const SESSION_KEY = 'plans.auth.session';

/** Avoids hitting the keychain on every API call. */
let cached: Session | null = null;
let loadInFlight: Promise<Session | null> | null = null;

type KeyValueStore = {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
};

/** SecureStore has no web implementation; the browser build falls back to it. */
function browserStore(): KeyValueStore | null {
  return (globalThis as { localStorage?: KeyValueStore }).localStorage ?? null;
}

async function readRaw(key: string): Promise<string | null> {
  if (Platform.OS === 'web') return browserStore()?.getItem(key) ?? null;

  try {
    return await SecureStore.getItemAsync(key);
  } catch (error) {
    // A locked keychain or a device without a secure enclave must not crash the app.
    devWarn('auth: could not read the saved session', error);
    return null;
  }
}

async function writeRaw(key: string, value: string): Promise<void> {
  if (Platform.OS === 'web') {
    browserStore()?.setItem(key, value);
    return;
  }

  await SecureStore.setItemAsync(key, value);
}

async function deleteRaw(key: string): Promise<void> {
  if (Platform.OS === 'web') {
    browserStore()?.removeItem(key);
    return;
  }

  await SecureStore.deleteItemAsync(key);
}

function parse(raw: string): Session | null {
  try {
    const parsed = JSON.parse(raw) as Partial<Session>;
    if (!parsed.token || typeof parsed.token !== 'string') return null;
    if (!parsed.user || typeof parsed.user.email !== 'string') return null;
    return {
      token: parsed.token,
      user: parsed.user,
      expiresAt: typeof parsed.expiresAt === 'number' ? parsed.expiresAt : null,
    };
  } catch {
    return null;
  }
}

/** The session already in memory, for synchronous reads after the first load. */
export function peekSession(): Session | null {
  return cached;
}

export function loadSession(): Promise<Session | null> {
  loadInFlight ??= (async () => {
    const raw = await readRaw(SESSION_KEY);
    if (!raw) return null;

    const session = parse(raw);
    if (!session) {
      // Corrupt or from an older shape: drop it rather than looping on it.
      await deleteRaw(SESSION_KEY);
      return null;
    }

    cached = session;
    return session;
  })();

  return loadInFlight;
}

export async function saveSession(session: Session): Promise<void> {
  cached = session;
  loadInFlight = Promise.resolve(session);
  await writeRaw(SESSION_KEY, JSON.stringify(session));
}

export async function clearSession(): Promise<void> {
  cached = null;
  loadInFlight = Promise.resolve(null);
  await deleteRaw(SESSION_KEY);
}

/**
 * Signalled by the API client when the server rejects our token, so the UI can
 * drop to the sign-in screen without every caller handling 401 by hand.
 */
type UnauthorizedHandler = () => void;
const unauthorizedHandlers = new Set<UnauthorizedHandler>();

export function onUnauthorized(handler: UnauthorizedHandler): () => void {
  unauthorizedHandlers.add(handler);
  return () => {
    unauthorizedHandlers.delete(handler);
  };
}

export function notifyUnauthorized(): void {
  for (const handler of unauthorizedHandlers) handler();
}

/**
 * The bearer token for the next request. Reads the keychain once per launch and
 * answers from memory afterwards.
 */
export async function getAccessToken(): Promise<string | null> {
  if (cached) return cached.token;
  const session = await loadSession();
  return session?.token ?? null;
}
