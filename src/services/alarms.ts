import * as IntentLauncher from 'expo-intent-launcher';
import { Platform } from 'react-native';

import { devWarn } from '@/lib/env';

/**
 * Android can hand a real alarm to the system Clock app. Apple offers no public
 * API for the Clock app, so on iOS plans only schedules a time-sensitive
 * notification — which is a deliberate platform limit, not an oversight.
 */

const ACTION_SET_ALARM = 'android.intent.action.SET_ALARM';

const EXTRA_HOUR = 'android.intent.extra.alarm.HOUR';
const EXTRA_MINUTES = 'android.intent.extra.alarm.MINUTES';
const EXTRA_MESSAGE = 'android.intent.extra.alarm.MESSAGE';
const EXTRA_SKIP_UI = 'android.intent.extra.alarm.SKIP_UI';
const EXTRA_VIBRATE = 'android.intent.extra.alarm.VIBRATE';

export type AlarmOutcome = {
  /** `silent` means the alarm was created without the user seeing the Clock app. */
  result: 'silent' | 'handed-off' | 'unsupported' | 'failed';
  message: string;
};

export function alarmsAvailable(): boolean {
  return Platform.OS === 'android';
}

/**
 * Creates an alarm at `hour:minute`.
 *
 * `SKIP_UI` needs `com.android.alarm.permission.SET_ALARM`, which a normal app
 * cannot hold, so the first attempt is expected to be refused on most devices.
 * When it is, we hand the user to the Clock app with the time pre-filled — the
 * alarm still ends up in the system Clock, exactly as the requirement asks.
 */
export async function createClockAlarm(hour: number, minute: number, message: string): Promise<AlarmOutcome> {
  if (!alarmsAvailable()) {
    return {
      result: 'unsupported',
      message: 'iOS has no public API for Clock alarms, so plans set a time-sensitive notification instead.',
    };
  }

  const baseExtra = {
    [EXTRA_HOUR]: hour,
    [EXTRA_MINUTES]: minute,
    [EXTRA_MESSAGE]: message.slice(0, 80),
    [EXTRA_VIBRATE]: true,
  };

  try {
    await IntentLauncher.startActivityAsync(ACTION_SET_ALARM, {
      extra: { ...baseExtra, [EXTRA_SKIP_UI]: true },
    });
    return { result: 'silent', message: 'Alarm added to your Clock app.' };
  } catch (error) {
    devWarn('silent alarm refused, handing off to the Clock app', error);
  }

  try {
    await IntentLauncher.startActivityAsync(ACTION_SET_ALARM, {
      extra: { ...baseExtra, [EXTRA_SKIP_UI]: false },
    });
    return { result: 'handed-off', message: 'Your Clock app opened with the alarm ready — tap Save.' };
  } catch (error) {
    devWarn('could not open the Clock app', error);
    return { result: 'failed', message: 'plans could not open your Clock app, so only the notification was set.' };
  }
}
