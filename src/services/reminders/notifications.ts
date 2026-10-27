import type * as ExpoNotifications from 'expo-notifications';
import { Platform } from 'react-native';

import { devWarn } from '@/lib/env';

/**
 * The single gateway to `expo-notifications`.
 *
 * `expo-notifications` requires its native module while it is being imported —
 * on Android `build/index.js` pulls in `TopicSubscriptionModule.android.js`,
 * which calls `requireNativeModule('ExpoTopicSubscriptionModule')` at module
 * scope. That module is absent in Expo Go on Android (push notifications were
 * removed there in SDK 53) and in any development build created before the
 * package was added. A plain top-level `import` therefore throws while the
 * bundle is still loading, which takes down screens that have nothing to do
 * with reminders.
 *
 * So the module is required lazily, once, here. If it is missing the app keeps
 * working: every function below becomes a safe no-op and `notificationsSupported`
 * tells the UI to explain why reminders are off instead of failing silently.
 */

type NotificationsModule = typeof ExpoNotifications;

let moduleCache: NotificationsModule | null = null;
let loadAttempted = false;
let loadError: string | null = null;

function load(): NotificationsModule | null {
  if (loadAttempted) return moduleCache;
  loadAttempted = true;

  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    moduleCache = require('expo-notifications') as NotificationsModule;
  } catch (error) {
    loadError = error instanceof Error ? error.message : String(error);
    devWarn('expo-notifications is not available in this build', loadError);
  }

  return moduleCache;
}

/** False in Expo Go on Android, and in a build made before adding the package. */
export const notificationsSupported: boolean = load() !== null;

export const NOTIFICATIONS_UNAVAILABLE_SHORT = 'Reminders are unavailable in this build.';

export const NOTIFICATIONS_UNAVAILABLE_DETAIL =
  'Expo Go on Android does not include the notifications module. Create a development build with “npx expo run:android” (or “eas build --profile development”) and install it.';

export function notificationsUnavailableReason(): string | null {
  return notificationsSupported ? null : (loadError ?? NOTIFICATIONS_UNAVAILABLE_DETAIL);
}

/** Android channels. Each one is a separate switch the user can turn off. */
export const CHANNELS = {
  reminders: 'plans-reminders',
  alarms: 'plans-alarms',
  digest: 'plans-digest',
} as const;

/** iOS/Android action groups, so a task can be finished from the lock screen. */
export const CATEGORIES = {
  task: 'plans_task',
  checkIn: 'plans_checkin',
  digest: 'plans_digest',
} as const;

export const ACTION_IDS = {
  done: 'PLANS_DONE',
  /** "Not yet" — reschedules instead of shaming. */
  later: 'PLANS_LATER',
  snoozeTen: 'PLANS_SNOOZE_10',
  openTask: 'PLANS_OPEN',
} as const;

/** What a notification is about. Used to pick wording and behaviour. */
export type NotificationKind = 'heads_up' | 'due' | 'nudge' | 'checkin' | 'digest';

export type NotificationData = {
  taskId?: string;
  kind: NotificationKind;
  bundledTaskIds?: string[];
};

export type NotificationSubscription = { remove: () => void };

const NOOP_SUBSCRIPTION: NotificationSubscription = { remove: () => undefined };

/**
 * Foreground presentation. `shouldShowBanner`/`shouldShowList` replaced the old
 * `shouldShowAlert` flag in SDK 53+, and Android needs a sound for the heads-up
 * to appear at all.
 */
export function configureNotificationHandler(): void {
  const notifications = load();
  if (!notifications) return;

  notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: true,
      shouldSetBadge: false,
      priority: notifications.AndroidNotificationPriority.HIGH,
    }),
  });
}

/** Checks permission without ever prompting. Boot uses this. */
export async function hasNotificationPermission(): Promise<boolean> {
  const notifications = load();
  if (!notifications) return false;

  const current = await notifications.getPermissionsAsync();
  return current.granted;
}

/** Asks for permission. Only onboarding and Settings call this. */
export async function ensureNotificationPermission(): Promise<boolean> {
  const notifications = load();
  if (!notifications) return false;

  const current = await notifications.getPermissionsAsync();
  if (current.granted) return true;
  if (!current.canAskAgain) return false;

  const next = await notifications.requestPermissionsAsync({
    ios: { allowAlert: true, allowBadge: true, allowSound: true },
  });
  return next.granted;
}

export async function ensureAndroidChannels(): Promise<void> {
  const notifications = load();
  if (!notifications) return;
  if (Platform.OS !== 'android') return;

  const {
    AndroidAudioContentType,
    AndroidAudioUsage,
    AndroidImportance,
    AndroidNotificationVisibility,
  } = notifications;

  await notifications.setNotificationChannelAsync(CHANNELS.alarms, {
    name: 'Alarms',
    importance: AndroidImportance.MAX,
    description: 'Exact, loud alarms you asked for.',
    sound: 'default',
    vibrationPattern: [0, 400, 200, 400],
    enableVibrate: true,
    enableLights: true,
    showBadge: true,
    lockscreenVisibility: AndroidNotificationVisibility.PUBLIC,
    audioAttributes: {
      usage: AndroidAudioUsage.ALARM,
      contentType: AndroidAudioContentType.SONIFICATION,
      flags: { enforceAudibility: true, requestHardwareAudioVideoSynchronization: false },
    },
  });

  await notifications.setNotificationChannelAsync(CHANNELS.reminders, {
    name: 'Reminders',
    importance: AndroidImportance.HIGH,
    description: 'One heads-up before a task, and one when it is time.',
    sound: 'default',
    vibrationPattern: [0, 200, 120, 200],
    enableVibrate: true,
    enableLights: true,
    showBadge: true,
    lockscreenVisibility: AndroidNotificationVisibility.PRIVATE,
    audioAttributes: {
      usage: AndroidAudioUsage.NOTIFICATION,
      contentType: AndroidAudioContentType.SONIFICATION,
      flags: { enforceAudibility: false, requestHardwareAudioVideoSynchronization: false },
    },
  });

  await notifications.setNotificationChannelAsync(CHANNELS.digest, {
    name: 'Morning digest',
    importance: AndroidImportance.DEFAULT,
    description: 'A single calm summary of your day.',
    sound: 'default',
    enableVibrate: false,
    showBadge: false,
    lockscreenVisibility: AndroidNotificationVisibility.PRIVATE,
  });
}

export async function ensureNotificationCategories(): Promise<void> {
  const notifications = load();
  if (!notifications) return;

  // `opensAppToForeground: false` is what makes "Done" act from the shade: the
  // listener in app-provider applies the change and the app never comes up.
  // Android drops the event when the process has been killed, which is why the
  // action is still listed as a normal (foregrounding) action in the digest.
  const fromTheShade: NonNullable<ExpoNotifications.NotificationAction['options']> = {
    opensAppToForeground: false,
  };

  await notifications.setNotificationCategoryAsync(CATEGORIES.task, [
    { identifier: ACTION_IDS.done, buttonTitle: 'Done', options: fromTheShade },
    { identifier: ACTION_IDS.later, buttonTitle: 'Not yet', options: fromTheShade },
    { identifier: ACTION_IDS.snoozeTen, buttonTitle: 'Snooze 10 min', options: fromTheShade },
  ]);

  await notifications.setNotificationCategoryAsync(CATEGORIES.checkIn, [
    { identifier: ACTION_IDS.done, buttonTitle: 'Done', options: fromTheShade },
    { identifier: ACTION_IDS.later, buttonTitle: 'Later', options: fromTheShade },
    { identifier: ACTION_IDS.snoozeTen, buttonTitle: 'Remind me in 10', options: fromTheShade },
  ]);

  await notifications.setNotificationCategoryAsync(CATEGORIES.digest, [
    { identifier: ACTION_IDS.openTask, buttonTitle: 'Open plans' },
  ]);
}

/** Set up once, at boot. Safe to call more than once. */
export async function configureNotifications(): Promise<boolean> {
  if (!notificationsSupported) return false;

  configureNotificationHandler();

  try {
    await ensureAndroidChannels();
    await ensureNotificationCategories();
  } catch (error) {
    devWarn('could not configure notification channels/categories', error);
  }

  return hasNotificationPermission();
}

/** Everything the app needs from a tapped notification or an action button. */
export type NotificationAction =
  | { type: 'complete'; taskId: string }
  | { type: 'later'; taskId: string }
  | { type: 'snooze'; taskId: string; minutes: number }
  | { type: 'open'; taskId: string | null; kind: NotificationKind | null };

export function parseNotificationAction(
  response: ExpoNotifications.NotificationResponse,
): NotificationAction | null {
  const data = (response.notification.request.content.data ?? {}) as NotificationData;
  const taskId = typeof data.taskId === 'string' ? data.taskId : null;
  const kind = data.kind ?? null;

  switch (response.actionIdentifier) {
    case ACTION_IDS.done:
      return taskId ? { type: 'complete', taskId } : { type: 'open', taskId: null, kind };
    case ACTION_IDS.later:
      return taskId ? { type: 'later', taskId } : { type: 'open', taskId: null, kind };
    case ACTION_IDS.snoozeTen:
      return taskId ? { type: 'snooze', taskId, minutes: 10 } : { type: 'open', taskId: null, kind };
    default:
      return { type: 'open', taskId, kind };
  }
}

/**
 * Handles the notification that launched the app from a cold start. The response
 * is cleared afterwards so a cold-start tap is only acted on once.
 */
export function takeInitialNotificationAction(): NotificationAction | null {
  const notifications = load();
  if (!notifications) return null;

  const response = notifications.getLastNotificationResponse();
  if (!response) return null;

  const action = parseNotificationAction(response);
  notifications.clearLastNotificationResponse();
  return action;
}

export function addNotificationReceivedListener(
  listener: (notification: ExpoNotifications.Notification) => void,
): NotificationSubscription {
  const notifications = load();
  return notifications ? notifications.addNotificationReceivedListener(listener) : NOOP_SUBSCRIPTION;
}

export function addNotificationResponseListener(
  listener: (response: ExpoNotifications.NotificationResponse) => void,
): NotificationSubscription {
  const notifications = load();
  return notifications ? notifications.addNotificationResponseReceivedListener(listener) : NOOP_SUBSCRIPTION;
}

export async function cancelEverything(): Promise<void> {
  const notifications = load();
  if (!notifications) return;
  await notifications.cancelAllScheduledNotificationsAsync();
}

export async function scheduledCount(): Promise<number> {
  const notifications = load();
  if (!notifications) return 0;

  const scheduled = await notifications.getAllScheduledNotificationsAsync();
  return scheduled.length;
}

export async function dismissAllPresented(): Promise<void> {
  const notifications = load();
  if (!notifications) return;
  await notifications.dismissAllNotificationsAsync();
}

export type ScheduleAtDateInput = {
  title: string;
  body: string;
  data: NotificationData;
  categoryIdentifier: string;
  at: number;
  channelId: string;
  /** `alarmClock` needs SCHEDULE_EXACT_ALARM on Android 12+. */
  delivery: 'bestEffort' | 'alarmClock';
  sound?: 'default' | 'defaultRingtone';
  timeSensitive?: boolean;
};

/**
 * One scheduled, absolute-time notification. Returns true when it was queued, so
 * the scheduler can count what it actually managed to set.
 */
export async function scheduleAtDate(input: ScheduleAtDateInput): Promise<boolean> {
  const notifications = load();
  if (!notifications) return false;

  // `delivery: 'alarmClock'` was added to the date trigger in SDK 58. On SDK 57
  // the key is simply ignored by `parseTrigger`, so keeping it here means one
  // code path serves both SDKs instead of silently losing exact alarms later.
  const trigger = {
    type: notifications.SchedulableTriggerInputTypes.DATE,
    date: new Date(input.at),
    channelId: input.channelId,
    delivery: input.delivery,
  };

  await notifications.scheduleNotificationAsync({
    content: {
      title: input.title,
      body: input.body,
      data: input.data,
      categoryIdentifier: input.categoryIdentifier,
      sound: input.sound ?? 'default',
      ...(input.timeSensitive ? { interruptionLevel: 'timeSensitive' as const } : {}),
    },
    trigger: trigger as unknown as ExpoNotifications.NotificationTriggerInput,
  });

  return true;
}

/** True while the device reports notification permission as granted. */
export async function getPermissionGranted(): Promise<boolean> {
  return hasNotificationPermission();
}
