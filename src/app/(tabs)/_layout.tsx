import { NativeTabs } from 'expo-router/unstable-native-tabs';

import { useTheme } from '@/hooks/use-theme';
import { useApp } from '@/providers/app-context';

/**
 * Three tabs, and no more: the timeline, the things waiting on an answer, and
 * settings. Native tabs give the platform's real tab bar, including the badge
 * behaviour users already understand.
 *
 * Note the import path: this project is on SDK 57, where native tabs are still
 * exported as `expo-router/unstable-native-tabs`. SDK 58 renames it to
 * `expo-router/native-tabs` — change this one line when you upgrade.
 */
export default function TabsLayout() {
  const theme = useTheme();
  const { needsUpdate, openCheckIns } = useApp();

  const attention = needsUpdate.length + openCheckIns.length;

  return (
    <NativeTabs
      backgroundColor={theme.background}
      blurEffect="systemDefault"
      iconColor={{ default: theme.textTertiary, selected: theme.accent }}
      labelStyle={{ default: { color: theme.textSecondary }, selected: { color: theme.accent } }}
      badgeBackgroundColor={theme.accent}
      badgeTextColor={theme.accentText}
      indicatorColor={theme.accentSoft}
      rippleColor={theme.backgroundSelected}>
      <NativeTabs.Trigger name="index">
        <NativeTabs.Trigger.Label>Today</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon sf={{ default: 'clock', selected: 'clock.fill' }} md="schedule" />
      </NativeTabs.Trigger>

      <NativeTabs.Trigger name="updates">
        <NativeTabs.Trigger.Label>Updates</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon sf={{ default: 'tray', selected: 'tray.fill' }} md="task_alt" />
        {attention > 0 ? <NativeTabs.Trigger.Badge>{String(attention)}</NativeTabs.Trigger.Badge> : null}
      </NativeTabs.Trigger>

      <NativeTabs.Trigger name="settings">
        <NativeTabs.Trigger.Label>Settings</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon sf={{ default: 'gearshape', selected: 'gearshape.fill' }} md="settings" />
      </NativeTabs.Trigger>
    </NativeTabs>
  );
}
