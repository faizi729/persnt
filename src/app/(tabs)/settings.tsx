import Constants from 'expo-constants';
import { Alert, Linking, Platform, StyleSheet, Switch, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Button } from '@/components/ui/button';
import { Icon } from '@/components/ui/icon';
import { Screen, ScreenHeader } from '@/components/ui/screen';
import { Segmented } from '@/components/ui/segmented';
import { SettingGroup, SettingRow } from '@/components/ui/setting-row';
import { ProgressBar, SectionHeader, Surface } from '@/components/ui/surface';
import { Spacing } from '@/constants/theme';
import { getDatabase } from '@/db/client';
import { useTheme } from '@/hooks/use-theme';
import { env } from '@/lib/env';
import { useApp } from '@/providers/app-context';
import { useAuth } from '@/providers/auth-context';
import { alarmsAvailable } from '@/services/alarms';
import { NOTIFICATIONS_UNAVAILABLE_DETAIL } from '@/services/reminders/notifications';
import type { FollowUpMode, ReminderStyle } from '@/types';

const LEAD_OPTIONS = [
  { value: 10, label: '10 min' },
  { value: 15, label: '15 min' },
  { value: 30, label: '30 min' },
  { value: 60, label: '1 hour' },
];

const CHECKIN_OPTIONS = [
  { value: 15, label: '15 min' },
  { value: 30, label: '30 min' },
  { value: 60, label: '1 hour' },
  { value: 120, label: '2 hours' },
];

const DIGEST_OPTIONS = [
  { value: 7, label: '7 am' },
  { value: 8, label: '8 am' },
  { value: 9, label: '9 am' },
  { value: 10, label: '10 am' },
];

/** Three presets instead of a dozen toggles — meaningful choice, fixed boundaries. */
const STYLE_OPTIONS: { value: ReminderStyle; label: string }[] = [
  { value: 'gentle', label: 'Gentle' },
  { value: 'direct', label: 'Direct' },
  { value: 'minimal', label: 'Minimal' },
];

const STYLE_COPY: Record<ReminderStyle, string> = {
  gentle: 'A soft heads-up, then a friendly nudge at the time. Nothing demanding.',
  direct: 'The time and the task, stated plainly. No extra words.',
  minimal: 'Only the alert at the time. No heads-up, no check-in.',
};

const FOLLOW_UP_OPTIONS: { value: FollowUpMode; label: string }[] = [
  { value: 'ask', label: 'Ask me' },
  { value: 'manual', label: 'Manual' },
  { value: 'summary', label: 'Summary' },
];

const FOLLOW_UP_COPY: Record<FollowUpMode, string> = {
  ask: 'One question shortly after the time. Ignore it and the task waits quietly.',
  manual: 'Plans never asks. Update tasks from the Updates tab when you want to.',
  summary: 'No check-in. Unfinished work is mentioned in the morning digest only.',
};

const QUIET_START_OPTIONS = [
  { value: 20, label: '8 pm' },
  { value: 21, label: '9 pm' },
  { value: 22, label: '10 pm' },
  { value: 23, label: '11 pm' },
];

const QUIET_END_OPTIONS = [
  { value: 5, label: '5 am' },
  { value: 6, label: '6 am' },
  { value: 7, label: '7 am' },
  { value: 8, label: '8 am' },
  { value: 9, label: '9 am' },
];

export default function SettingsScreen() {
  const {
    settings,
    usage,
    updateSettings,
    notificationPermission,
    notificationsAvailable,
    calendarPermission,
    requestCalendarAccess,
    refresh,
    showBanner,
  } = useApp();
  const theme = useTheme();
  const { user, signOut } = useAuth();

  const version = Constants.expoConfig?.version ?? '1.0.0';
  const usedRatio = usage.limit > 0 ? usage.entries / usage.limit : 0;

  const confirmSignOut = () => {
    Alert.alert('Sign out?', 'Every reminder stays on this phone. You can sign back in any time.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Sign out', style: 'destructive', onPress: () => void signOut() },
    ]);
  };

  const confirmReset = () => {
    Alert.alert(
      'Delete all reminders?',
      'Every task on this phone will be removed, including their notifications. This cannot be undone.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete everything',
          style: 'destructive',
          onPress: () => {
            void (async () => {
              const db = await getDatabase();
              await db.execAsync('DELETE FROM tasks; DELETE FROM check_ins; DELETE FROM ai_usage;');
              await refresh();
              showBanner('All reminders deleted.', 'info');
            })();
          },
        },
      ],
    );
  };

  return (
    <Screen>
      <ScreenHeader
        eyebrow="plans"
        title="Settings"
        subtitle="Few options on purpose — nothing here changes how a task behaves."
      />

      {/* Plan — hidden while the app is free. Set EXPO_PUBLIC_PAYWALL_ENABLED=true to bring it back. */}
      {env.paywallEnabled ? (
        <View style={styles.section}>
        <SectionHeader title="Plan" />
        <Surface style={styles.planCard}>
          <View style={styles.planTop}>
            <View style={styles.planText}>
              <ThemedText type="subtitle">{settings.pro ? 'Pro' : 'Free'}</ThemedText>
              <ThemedText type="caption" themeColor="textSecondary">
                {settings.pro
                  ? `₹${env.proPriceMonthlyInr}/month or ₹${env.proPriceYearlyInr}/year · UPI Autopay`
                  : `₹${env.proPriceMonthlyInr}/month for about ${env.proDailyAiEntries} entries a day`}
              </ThemedText>
            </View>
            <Icon name="sparkles" size={22} tintColor={settings.pro ? theme.accent : theme.textTertiary} />
          </View>

          <View style={styles.quotaBlock}>
            <View style={styles.quotaLabels}>
              <ThemedText type="caption" themeColor="textSecondary">
                AI entries today
              </ThemedText>
              <ThemedText type="caption" themeColor="textTertiary">
                {usage.entries} of {usage.limit}
              </ThemedText>
            </View>
            <ProgressBar value={usedRatio} color={usage.exhausted ? theme.warning : theme.accent} />
          </View>

          {!settings.pro ? (
            <Button
              label={`Go Pro · ₹${env.proPriceMonthlyInr}/month`}
              icon="sparkles"
              onPress={() =>
                Alert.alert(
                  'UPI Autopay',
                  `Pro is ₹${env.proPriceMonthlyInr} a month or ₹${env.proPriceYearlyInr} a year, paid by UPI Autopay so it renews on its own. Billing is not connected in this build yet — use the preview switch below to try the Pro experience.`,
                  [{ text: 'Got it' }],
                )
              }
            />
          ) : null}

          <SettingRow
            title="Pro preview"
            subtitle="Billing is not wired up yet. Turn this on to test Pro limits and behaviour."
            control={
              <Switch
                value={settings.pro}
                onValueChange={(value) => void updateSettings({ pro: value })}
                trackColor={{ true: theme.accent, false: theme.rail }}
              />
            }
          />
        </Surface>
      </View>
      ) : null}

      {/* Account — the only thing in this app the server knows about. */}
      <View style={styles.section}>
        <SectionHeader title="Account" />
        <Surface>
          <SettingGroup>
            <SettingRow
              title={user?.email ?? 'Not signed in'}
              subtitle="Signing out does not delete a single task — everything stays on this phone."
              control={<Icon name="account" size={22} tintColor={theme.accent} />}
            />
            <SettingRow
              title="Sign out"
              subtitle="You stay signed in otherwise, on this device, for good."
              control={<Button label="Sign out" variant="danger" onPress={confirmSignOut} />}
            />
          </SettingGroup>
        </Surface>
      </View>

      {/* How Plans helps */}
      <View style={styles.section}>
        <SectionHeader title="How Plans helps" />
        <Surface>
          <SettingGroup>
            <SettingRow
              title="Reminder style"
              subtitle={STYLE_COPY[settings.reminderStyle]}
              accessor={
                <Segmented
                  options={STYLE_OPTIONS}
                  value={settings.reminderStyle}
                  onChange={(value) => void updateSettings({ reminderStyle: value })}
                />
              }
            />
            <SettingRow
              title="Check-ins"
              subtitle={FOLLOW_UP_COPY[settings.followUp]}
              accessor={
                <Segmented
                  options={FOLLOW_UP_OPTIONS}
                  value={settings.followUp}
                  onChange={(value) => void updateSettings({ followUp: value })}
                />
              }
            />
            <SettingRow
              title="Quiet hours"
              subtitle={
                settings.quietHoursEnabled
                  ? `Heads-ups, check-ins and the digest wait until ${QUIET_END_OPTIONS.find((option) => option.value === settings.quietHoursEnd)?.label ?? '7 am'}. A reminder you set inside this window still fires.`
                  : 'Off — anything can arrive at any hour.'
              }
              control={
                <Switch
                  value={settings.quietHoursEnabled}
                  onValueChange={(value) => void updateSettings({ quietHoursEnabled: value })}
                  trackColor={{ true: theme.accent, false: theme.rail }}
                />
              }
            />
            {settings.quietHoursEnabled ? (
              <>
                <SettingRow
                  title="Quiet from"
                  accessor={
                    <Segmented
                      options={QUIET_START_OPTIONS}
                      value={settings.quietHoursStart}
                      onChange={(value) => void updateSettings({ quietHoursStart: value })}
                    />
                  }
                />
                <SettingRow
                  title="Until"
                  accessor={
                    <Segmented
                      options={QUIET_END_OPTIONS}
                      value={settings.quietHoursEnd}
                      onChange={(value) => void updateSettings({ quietHoursEnd: value })}
                    />
                  }
                />
              </>
            ) : null}
          </SettingGroup>
        </Surface>
      </View>

      {/* Reminders */}
      <View style={styles.section}>
        <SectionHeader title="Reminders" />
        <Surface>
          <SettingGroup>
            <SettingRow
              title="Heads-up before a task"
              subtitle="Every task gets this one warning, then an alert at the time."
              accessor={
                <Segmented
                  options={LEAD_OPTIONS}
                  value={settings.leadMinutes}
                  onChange={(value) => void updateSettings({ leadMinutes: value })}
                />
              }
            />
            <SettingRow
              title="Check-in after a task"
              subtitle="How long after the time plans asks whether it was done."
              accessor={
                <Segmented
                  options={CHECKIN_OPTIONS}
                  value={settings.checkInDelayMinutes}
                  onChange={(value) => void updateSettings({ checkInDelayMinutes: value })}
                />
              }
            />
            <SettingRow
              title="Bundle alerts landing together"
              subtitle="Tasks within 15 minutes of each other share one notification instead of several."
              control={
                <Switch
                  value={settings.bundleSameHour}
                  onValueChange={(value) => void updateSettings({ bundleSameHour: value })}
                  trackColor={{ true: theme.accent, false: theme.rail }}
                />
              }
            />
            <SettingRow
              title="Morning digest"
              subtitle="One calm notification listing the day ahead."
              control={
                <Switch
                  value={settings.digestEnabled}
                  onValueChange={(value) => void updateSettings({ digestEnabled: value })}
                  trackColor={{ true: theme.accent, false: theme.rail }}
                />
              }
            />
            {settings.digestEnabled ? (
              <SettingRow
                title="Digest time"
                accessor={
                  <Segmented
                    options={DIGEST_OPTIONS}
                    value={settings.digestHour}
                    onChange={(value) => void updateSettings({ digestHour: value })}
                  />
                }
              />
            ) : null}
          </SettingGroup>
        </Surface>
      </View>

      {/* This phone */}
      <View style={styles.section}>
        <SectionHeader title="This phone" />
        <Surface>
          <SettingGroup>
            <SettingRow
              title="Notifications"
              subtitle={
                !notificationsAvailable
                  ? NOTIFICATIONS_UNAVAILABLE_DETAIL
                  : notificationPermission
                    ? 'Allowed. Reminders fire locally, so they work without internet.'
                    : 'Not allowed yet — without this, plans cannot remind you.'
              }
              control={
                !notificationsAvailable ? (
                  <Icon name="warning" size={20} tintColor={theme.warning} />
                ) : notificationPermission ? (
                  <Icon name="checkFilled" size={20} tintColor={theme.success} />
                ) : (
                  <Button label="Settings" variant="secondary" haptic={false} onPress={() => void Linking.openSettings()} />
                )
              }
            />
            <SettingRow
              title="Calendar"
              subtitle={
                calendarPermission
                  ? 'plans keeps its own calendar, so your personal ones stay untouched.'
                  : 'Not allowed yet. Grant it to mirror reminders into your calendar.'
              }
              control={
                <Switch
                  value={settings.calendarSync && calendarPermission}
                  onValueChange={(value) => {
                    if (value && !calendarPermission) void requestCalendarAccess();
                    else void updateSettings({ calendarSync: value });
                  }}
                  trackColor={{ true: theme.accent, false: theme.rail }}
                  disabled={Platform.OS === 'web'}
                />
              }
            />
            <SettingRow
              title="Real alarms"
              subtitle={
                alarmsAvailable()
                  ? 'When you ask for an alarm, plans hands the time to your Clock app.'
                  : 'iOS has no public Clock-alarm API, so plans uses a time-sensitive notification instead.'
              }
              control={
                <Switch
                  value={settings.alarmsEnabled && alarmsAvailable()}
                  onValueChange={(value) => void updateSettings({ alarmsEnabled: value })}
                  trackColor={{ true: theme.accent, false: theme.rail }}
                  disabled={!alarmsAvailable()}
                />
              }
            />
          </SettingGroup>
        </Surface>
      </View>

      {/* About */}
      <View style={styles.section}>
        <SectionHeader title="About" />
        <Surface>
          <SettingGroup>
            <SettingRow title="Version" subtitle={`${version} · ${env.appEnv}`} />
            <SettingRow
              title="Where your data lives"
              subtitle="In a local database on this phone. The AI proxy handles your sentence and never stores your tasks."
            />
            <SettingRow
              title="Server"
              subtitle={env.apiBaseUrl}
              control={
                <Button
                  label="Test"
                  variant="ghost"
                  haptic={false}
                  onPress={() => void Linking.openURL(`${env.apiBaseUrl}/health`)}
                />
              }
            />
            <SettingRow
              title="Delete all reminders"
              subtitle="Removes every task, check-in and AI entry from this phone."
              tone="danger"
              control={<Button label="Delete" variant="danger" haptic={false} onPress={confirmReset} />}
            />
          </SettingGroup>
        </Surface>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  section: {
    gap: Spacing.two,
  },
  planCard: {
    gap: Spacing.three,
  },
  planTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  planText: {
    flex: 1,
    gap: Spacing.half,
  },
  quotaBlock: {
    gap: Spacing.two,
  },
  quotaLabels: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
});
