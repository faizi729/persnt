import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AppState, type AppStateStatus } from 'react-native';

import { getDatabase } from '@/db/client';
import { DEFAULT_SETTINGS, readSettings, writeSettings } from '@/db/settings.repo';
import { pruneUsage, readDailyUsage, type DailyUsage } from '@/db/usage.repo';
import { buildTimeline, selectNeedsUpdate, selectOpenCheckIns, selectRecentDone } from '@/lib/selectors';
import { ensureCalendarPermission } from '@/services/calendar';
import { reconcile } from '@/services/reconciler';
import { applyNotificationAction } from '@/services/reminders/actions';
import {
  NOTIFICATIONS_UNAVAILABLE_DETAIL,
  NOTIFICATIONS_UNAVAILABLE_SHORT,
  addNotificationReceivedListener,
  addNotificationResponseListener,
  configureNotifications,
  notificationsSupported,
  parseNotificationAction,
  takeInitialNotificationAction,
} from '@/services/reminders/notifications';
import { loadActiveTasks, loadTasks, refreshReminders } from '@/services/tasks';
import type { AppSettings, Task } from '@/types';

import { AppContext, type AppContextValue, type Banner, type NotificationIntent } from './app-context';

const RECONCILE_INTERVAL_MS = 60_000;

export function AppProvider({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false);
  const [bootError, setBootError] = useState<string | null>(null);
  const [now, setNow] = useState(0);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [activeTasks, setActiveTasks] = useState<Task[]>([]);
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [usage, setUsage] = useState<DailyUsage>({
    day: '',
    entries: 0,
    limit: 5,
    remaining: 5,
    exhausted: false,
  });
  const [notificationPermission, setNotificationPermission] = useState(false);
  const [calendarPermission, setCalendarPermission] = useState(false);
  const [notificationIntent, setNotificationIntent] = useState<NotificationIntent | null>(null);
  const [banner, setBanner] = useState<Banner | null>(null);

  const bannerId = useRef(0);

  const showBanner = useCallback((message: string, tone: Banner['tone'] = 'info') => {
    bannerId.current += 1;
    setBanner({ id: bannerId.current, message, tone });
  }, []);

  const dismissBanner = useCallback(() => setBanner(null), []);

  const refresh = useCallback(async () => {
    const db = await getDatabase();
    const [all, active, stored] = await Promise.all([loadTasks(), loadActiveTasks(), readSettings(db)]);
    const usageToday = await readDailyUsage(db, stored.pro);

    setTasks(all);
    setActiveTasks(active);
    setSettings(stored);
    setUsage(usageToday);
    setNow(Date.now());
  }, []);

  /**
   * The database is the source of truth for settings, so the patch is written
   * first and read back — no cached copy can drift from what is stored.
   */
  const updateSettings = useCallback(
    async (patch: Partial<AppSettings>) => {
      const db = await getDatabase();
      await writeSettings(db, patch);

      const next = await readSettings(db);
      setSettings(next);
      await refreshReminders();
      await refresh();
      setUsage(await readDailyUsage(db, next.pro));
    },
    [refresh],
  );

  const requestCalendarAccess = useCallback(async () => {
    const granted = await ensureCalendarPermission();
    setCalendarPermission(granted);
    if (granted) await updateSettings({ calendarSync: true });
    return granted;
  }, [updateSettings]);

  const clearNotificationIntent = useCallback(() => setNotificationIntent(null), []);

  // ---- boot ---------------------------------------------------------------
  useEffect(() => {
    let cancelled = false;

    (async () => {
      try {
        const db = await getDatabase();

        const granted = await configureNotifications();
        if (cancelled) return;
        setNotificationPermission(granted);

        // Tell the truth about a build without the notifications module instead
        // of leaving the user wondering why nothing ever reminds them.
        if (!notificationsSupported) {
          showBanner(`${NOTIFICATIONS_UNAVAILABLE_SHORT} ${NOTIFICATIONS_UNAVAILABLE_DETAIL}`, 'warning');
        }

        await pruneUsage(db).catch(() => undefined);

        const calendarGranted = await ensureCalendarPermission().catch(() => false);
        if (cancelled) return;
        setCalendarPermission(calendarGranted);

        // Before onboarding, never assume we may write to the user's calendar.
        const stored = await readSettings(db);
        if (!stored.onboardingComplete && stored.calendarSync && !calendarGranted) {
          await writeSettings(db, { calendarSync: false });
        }

        await reconcile();
        await refresh();
        if (cancelled) return;

        const initial = takeInitialNotificationAction();
        if (initial) {
          setNotificationIntent({
            nonce: Date.now(),
            taskId: initial.taskId ?? null,
            kind: initial.type === 'open' ? (initial.kind ?? null) : initial.type,
          });
        }

        setReady(true);
      } catch (error) {
        if (cancelled) return;
        setBootError(error instanceof Error ? error.message : 'plans could not start.');
        setReady(true);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [refresh, showBanner]);

  // ---- taps while the app is running --------------------------------------
  useEffect(() => {
    const received = addNotificationReceivedListener(() => {
      // Refresh so the list matches the alert the user is looking at.
      void refresh();
    });

    const responded = addNotificationResponseListener((response) => {
      const action = parseNotificationAction(response);
      if (!action) return;

      void (async () => {
        const outcome = await applyNotificationAction(action);
        await refresh();

        if (outcome.message) showBanner(outcome.message, outcome.tone);
        if (outcome.taskId) {
          setNotificationIntent({ nonce: Date.now(), taskId: outcome.taskId, kind: action.type });
        }
      })();
    });

    return () => {
      received.remove();
      responded.remove();
    };
  }, [refresh, showBanner]);

  // ---- foreground reconciliation ------------------------------------------
  useEffect(() => {
    if (!ready) return;

    const handleState = (state: AppStateStatus) => {
      if (state === 'active') {
        setNow(Date.now());
        void reconcile().then(refresh);
      }
    };

    const subscription = AppState.addEventListener('change', handleState);
    const timer = setInterval(() => {
      if (AppState.currentState === 'active') void refresh();
    }, RECONCILE_INTERVAL_MS);

    return () => {
      subscription.remove();
      clearInterval(timer);
    };
  }, [ready, refresh]);

  // ---- banner auto-dismiss ------------------------------------------------
  useEffect(() => {
    if (!banner) return;
    const timer = setTimeout(() => setBanner(null), 5200);
    return () => clearTimeout(timer);
  }, [banner]);

  const value = useMemo<AppContextValue>(
    () => ({
      ready,
      bootError,
      now,
      tasks,
      activeTasks,
      settings,
      usage,
      timeline: buildTimeline(tasks, now),
      needsUpdate: selectNeedsUpdate(tasks),
      openCheckIns: selectOpenCheckIns(tasks, now),
      recentDone: selectRecentDone(tasks),
      notificationPermission,
      notificationsAvailable: notificationsSupported,
      calendarPermission,
      notificationIntent,
      clearNotificationIntent,
      refresh,
      updateSettings,
      banner,
      showBanner,
      dismissBanner,
      requestCalendarAccess,
    }),
    [
      ready,
      bootError,
      now,
      tasks,
      activeTasks,
      settings,
      usage,
      notificationPermission,
      calendarPermission,
      notificationIntent,
      clearNotificationIntent,
      refresh,
      updateSettings,
      banner,
      showBanner,
      dismissBanner,
      requestCalendarAccess,
    ],
  );

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

