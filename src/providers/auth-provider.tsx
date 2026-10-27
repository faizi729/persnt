import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';

import { loginRequest, meRequest, registerRequest } from '@/services/api/auth';
import { isApiError } from '@/services/api/client';
import {
  clearSession,
  loadSession,
  onUnauthorized,
  saveSession,
  type AuthUser,
} from '@/services/auth/session';

import { AuthContext, type AuthContextValue, type AuthStatus } from './auth-context';

/**
 * Owns whether someone is signed in.
 *
 * A token on the device is enough to be signed in: the app is local-first, so an
 * offline phone must still open straight to its tasks. The server is asked once
 * per launch purely to notice a revoked account, and a rejected token anywhere
 * in the app lands here through `onUnauthorized`.
 */
export function AuthProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<AuthStatus>('loading');
  const [user, setUser] = useState<AuthUser | null>(null);

  useEffect(() => {
    let active = true;

    void (async () => {
      const session = await loadSession();
      if (!active) return;

      if (!session) {
        setStatus('signedOut');
        return;
      }

      setUser(session.user);
      setStatus('signedIn');

      try {
        const current = await meRequest();
        if (active) setUser(current);
      } catch (error) {
        // Only a rejection signs the user out. A dead server, a timeout or no
        // network must leave the saved session alone.
        const rejected = isApiError(error) && (error.status === 401 || error.code === 'invalid_token');
        if (active && rejected) {
          await clearSession();
          setUser(null);
          setStatus('signedOut');
        }
      }
    })();

    return () => {
      active = false;
    };
  }, []);

  useEffect(
    () =>
      onUnauthorized(() => {
        void clearSession();
        setUser(null);
        setStatus('signedOut');
      }),
    [],
  );

  const signIn = useCallback(async (email: string, password: string) => {
    const session = await loginRequest(email, password);
    await saveSession(session);
    setUser(session.user);
    setStatus('signedIn');
  }, []);

  const signUp = useCallback(async (email: string, password: string) => {
    const session = await registerRequest(email, password);
    await saveSession(session);
    setUser(session.user);
    setStatus('signedIn');
  }, []);

  const signOut = useCallback(async () => {
    await clearSession();
    setUser(null);
    setStatus('signedOut');
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({ status, user, signIn, signUp, signOut }),
    [status, user, signIn, signUp, signOut],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
