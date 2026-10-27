import { requestRecordingPermissionsAsync } from 'expo-audio';
import { router } from 'expo-router';
import { useState } from 'react';
import { Platform, StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Button } from '@/components/ui/button';
import { Icon, type IconName } from '@/components/ui/icon';
import { Screen } from '@/components/ui/screen';
import { Surface } from '@/components/ui/surface';
import { Radius, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { useApp } from '@/providers/app-context';
import { ensureCalendarPermission } from '@/services/calendar';
import {
  NOTIFICATIONS_UNAVAILABLE_DETAIL,
  ensureNotificationPermission,
} from '@/services/reminders/notifications';

type Step = {
  icon: IconName;
  title: string;
  body: string;
  actionLabel: string;
  run?: () => Promise<boolean>;
  deniedNote?: string;
};

function buildSteps(notificationsSupported: boolean): Step[] {
  const notificationsStep: Step = notificationsSupported
    ? {
        icon: 'bell',
        title: 'Reminders that work offline',
        body: 'Notifications are scheduled on your phone, so a reminder arrives even with no internet and no signal.',
        actionLabel: 'Allow notifications',
        run: ensureNotificationPermission,
        deniedNote: 'You can turn this on later from Settings. Without it, plans cannot remind you.',
      }
    : {
        // Expo Go on Android has no notifications module. Say so plainly rather
        // than letting the user create reminders that can never fire.
        icon: 'warning',
        title: 'Reminders need a development build',
        body: `${NOTIFICATIONS_UNAVAILABLE_DETAIL}\n\nYour tasks, steps and check-ins all work in the meantime.`,
        actionLabel: 'I understand',
      };

  return [
    notificationsStep,
    {
      icon: 'calendar',
      title: 'One place for your plans',
      body: 'plans creates its own calendar entry for each timed reminder, so your day shows up wherever you already look.',
      actionLabel: 'Allow calendar',
      run: ensureCalendarPermission,
      deniedNote: 'Calendar sync stays off until you allow it. Nothing else changes.',
    },
    {
      icon: 'mic',
      title: 'Talk instead of typing',
      body: 'Say something like “kal subah 9 baje gym” or “call mom at 6” — plans writes it down, in Hindi, English, or both.',
      actionLabel: 'Allow microphone',
      run: async () => (await requestRecordingPermissionsAsync()).granted,
      deniedNote: 'The mic stays off until you allow it. You can always type instead.',
    },
  ];
}

export default function OnboardingScreen() {
  const { updateSettings, refresh, showBanner, notificationsAvailable } = useApp();
  const theme = useTheme();

  const steps = buildSteps(notificationsAvailable);

  const [index, setIndex] = useState(0);
  const [busy, setBusy] = useState(false);

  const step = steps[index] as Step;
  const isLast = index === steps.length - 1;

  const finish = async () => {
    await updateSettings({ onboardingComplete: true });
    await refresh();
    router.back();
    showBanner('You are all set. Say your first reminder out loud.', 'success');
  };

  const runStep = async () => {
    setBusy(true);
    try {
      const granted = step.run ? await step.run() : true;

      if (step.run && !granted && step.deniedNote) showBanner(step.deniedNote, 'warning');
      else if (step.run && granted) showBanner('Allowed.', 'success');
    } finally {
      setBusy(false);
      if (isLast) await finish();
      else setIndex((current) => current + 1);
    }
  };

  const skipStep = async () => {
    if (isLast) await finish();
    else setIndex((current) => current + 1);
  };

  const skipAll = async () => {
    await updateSettings({ onboardingComplete: true, calendarSync: false });
    router.back();
  };

  return (
    <Screen scroll={false}>
      <View style={styles.container}>
        <View style={styles.dots}>
          {steps.map((entry, position) => (
            <View
              key={entry.title}
              style={[
                styles.dot,
                {
                  backgroundColor: position <= index ? theme.accent : theme.rail,
                  width: position === index ? 22 : 8,
                },
              ]}
            />
          ))}
        </View>

        <Surface style={styles.card}>
          <View style={[styles.iconWrap, { backgroundColor: theme.accentSoft }]}>
            <Icon name={step.icon} size={30} tintColor={theme.accent} />
          </View>

          <ThemedText type="title" style={styles.title}>
            {step.title}
          </ThemedText>
          <ThemedText type="small" themeColor="textSecondary" style={styles.body}>
            {step.body}
          </ThemedText>

          {Platform.OS === 'ios' && step.icon === 'bell' ? (
            <ThemedText type="caption" themeColor="textTertiary">
              On iOS there is no public Clock-alarm API, so alarms arrive as time-sensitive notifications.
            </ThemedText>
          ) : null}
        </Surface>

        <View style={styles.actions}>
          <Button label={step.actionLabel} size="large" loading={busy} onPress={() => void runStep()} />
          <Button label={isLast ? 'Finish later' : 'Not now'} variant="ghost" haptic={false} onPress={() => void skipStep()} />
          {index > 0 ? (
            <Button label="Skip setup" variant="ghost" haptic={false} onPress={() => void skipAll()} />
          ) : null}
        </View>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    justifyContent: 'center',
    gap: Spacing.four,
  },
  dots: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: Spacing.one + 2,
  },
  dot: {
    height: 8,
    borderRadius: Radius.pill,
  },
  card: {
    alignItems: 'center',
    gap: Spacing.three,
    paddingVertical: Spacing.four,
  },
  iconWrap: {
    width: 64,
    height: 64,
    borderRadius: Radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: {
    textAlign: 'center',
  },
  body: {
    textAlign: 'center',
    maxWidth: 340,
  },
  actions: {
    gap: Spacing.two,
  },
});
