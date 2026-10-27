import { SymbolView } from 'expo-symbols';
import type { AndroidSymbol } from 'expo-symbols';
import type { ColorValue, StyleProp, ViewStyle } from 'react-native';
import type { SFSymbol } from 'sf-symbols-typescript';

import { useTheme } from '@/hooks/use-theme';

/**
 * One registry for every icon in the app.
 *
 * SF Symbols cover iOS, Material Symbols cover Android and web. Keeping the
 * pairs in one table means a rename can never drift between platforms, and it
 * keeps the type unions honest — a typo fails the build instead of silently
 * rendering nothing.
 */
export const ICONS = {
  clock: { ios: 'clock', android: 'schedule', web: 'schedule' },
  check: { ios: 'checkmark.circle', android: 'check_circle', web: 'check_circle' },
  checkFilled: { ios: 'checkmark.circle.fill', android: 'task_alt', web: 'task_alt' },
  settings: { ios: 'gearshape', android: 'settings', web: 'settings' },
  account: { ios: 'person.crop.circle', android: 'account_circle', web: 'account_circle' },
  alarm: { ios: 'alarm', android: 'alarm', web: 'alarm' },
  calendar: { ios: 'calendar', android: 'event', web: 'event' },
  calendarAdd: { ios: 'calendar.badge.plus', android: 'edit_calendar', web: 'edit_calendar' },
  history: { ios: 'clock.arrow.circlepath', android: 'history', web: 'history' },
  inbox: { ios: 'tray', android: 'inbox', web: 'inbox' },
  bell: { ios: 'bell', android: 'notifications', web: 'notifications' },
  bellAdd: { ios: 'bell.badge', android: 'notification_add', web: 'notification_add' },
  today: { ios: 'sun.max', android: 'today', web: 'today' },
  list: { ios: 'list.bullet', android: 'list', web: 'list' },
  steps: { ios: 'list.bullet.circle', android: 'pending_actions', web: 'pending_actions' },
  mic: { ios: 'mic.fill', android: 'mic', web: 'mic' },
  plus: { ios: 'plus', android: 'add', web: 'add' },
  plusCircle: { ios: 'plus.circle.fill', android: 'add_circle', web: 'add_circle' },
  sparkles: { ios: 'sparkles', android: 'auto_awesome', web: 'auto_awesome' },
  wand: { ios: 'wand.and.stars', android: 'auto_awesome', web: 'auto_awesome' },
  trash: { ios: 'trash', android: 'delete', web: 'delete' },
  close: { ios: 'xmark', android: 'close', web: 'close' },
  chevron: { ios: 'chevron.right', android: 'chevron_right', web: 'chevron_right' },
  external: { ios: 'arrow.up.right.square', android: 'north_east', web: 'north_east' },
  repeat: { ios: 'arrow.clockwise', android: 'repeat', web: 'repeat' },
  snooze: { ios: 'moon.zzz', android: 'snooze', web: 'snooze' },
  timer: { ios: 'hourglass', android: 'timer', web: 'timer' },
  waveform: { ios: 'waveform', android: 'graphic_eq', web: 'graphic_eq' },
  stop: { ios: 'stop.circle.fill', android: 'stop_circle', web: 'stop_circle' },
  more: { ios: 'ellipsis', android: 'more_horiz', web: 'more_horiz' },
  tune: { ios: 'gearshape.2', android: 'tune', web: 'tune' },
  help: { ios: 'questionmark.circle', android: 'help', web: 'help' },
  warning: { ios: 'exclamationmark.triangle', android: 'warning', web: 'warning' },
  idea: { ios: 'lightbulb', android: 'lightbulb', web: 'lightbulb' },
} satisfies Record<string, { ios: SFSymbol; android: AndroidSymbol; web: AndroidSymbol }>;

export type IconName = keyof typeof ICONS;

export type IconProps = {
  name: IconName;
  size?: number;
  tintColor?: ColorValue;
  weight?: 'regular' | 'medium' | 'semibold' | 'bold';
  style?: StyleProp<ViewStyle>;
};

export function Icon({ name, size = 18, tintColor, weight = 'semibold', style }: IconProps) {
  const theme = useTheme();
  const resolved = ICONS[name];

  return (
    <SymbolView
      name={{ ios: resolved.ios, android: resolved.android, web: resolved.web }}
      size={size}
      weight={weight}
      tintColor={tintColor ?? theme.text}
      style={style}
    />
  );
}
