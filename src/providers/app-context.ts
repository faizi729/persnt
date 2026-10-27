import { createContext, useContext } from 'react';

import type { DailyUsage } from '@/db/usage.repo';
import type { TimelineSection } from '@/lib/selectors';
import type { AppSettings, Task } from '@/types';

export type BannerTone = 'info' | 'success' | 'warning' | 'danger';
export type Banner = { id: number; message: string; tone: BannerTone };

/** Set when a notification asks the app to reveal something specific. */
export type NotificationIntent = {
  nonce: number;
  taskId: string | null;
  kind: string | null;
};

export type AppContextValue = {
  ready: boolean;
  bootError: string | null;
  /** Refreshed every minute and on foreground, so screens never read the clock. */
  now: number;
  tasks: Task[];
  activeTasks: Task[];
  settings: AppSettings;
  usage: DailyUsage;
  timeline: TimelineSection[];
  needsUpdate: Task[];
  openCheckIns: Task[];
  recentDone: Task[];
  notificationPermission: boolean;
  /** False in Expo Go on Android or in a build made before adding the module. */
  notificationsAvailable: boolean;
  calendarPermission: boolean;
  notificationIntent: NotificationIntent | null;
  clearNotificationIntent: () => void;
  refresh: () => Promise<void>;
  updateSettings: (patch: Partial<AppSettings>) => Promise<void>;
  banner: Banner | null;
  showBanner: (message: string, tone?: BannerTone) => void;
  dismissBanner: () => void;
  requestCalendarAccess: () => Promise<boolean>;
};

export const AppContext = createContext<AppContextValue | null>(null);

export function useApp(): AppContextValue {
  const context = useContext(AppContext);
  if (!context) throw new Error('useApp must be used inside <AppProvider>.');
  return context;
}
