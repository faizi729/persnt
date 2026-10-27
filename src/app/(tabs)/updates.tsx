import { useRouter } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { CheckInCard } from '@/components/check-in-card';
import { SayWhatIsDone } from '@/components/say-whats-done';
import { TaskRow } from '@/components/task-row';
import { ThemedText } from '@/components/themed-text';
import { EmptyState } from '@/components/ui/empty-state';
import { AnimatedListItem, Screen, ScreenHeader } from '@/components/ui/screen';
import { SectionHeader } from '@/components/ui/surface';
import { Spacing } from '@/constants/theme';
import { useApp } from '@/providers/app-context';
import { answerCheckIn } from '@/services/tasks';

/**
 * Everything waiting on the user: the check-ins that are open right now, then
 * the tasks that were ignored long enough to stop alerting, then a short history
 * of what has been finished.
 */
export default function UpdatesScreen() {
  const { openCheckIns, needsUpdate, recentDone, refresh, showBanner } = useApp();
  const router = useRouter();
  const [resolving, setResolving] = useState<string | null>(null);

  const openTask = (taskId: string) => router.push(`/task/${taskId}`);

  const resolve = async (taskId: string, response: 'done' | 'not_yet', minutes: number | null) => {
    setResolving(taskId);
    try {
      await answerCheckIn(taskId, response, minutes);
      await refresh();

      if (response === 'done') showBanner('Marked done. Nice.', 'success');
      else if (minutes) showBanner(`Moved ${minutes === 60 ? 'an hour' : `${minutes} minutes`} later.`, 'info');
      else showBanner('Okay — it will wait in Needs update. Nothing else will alert.', 'info');
    } finally {
      setResolving(null);
    }
  };

  const nothingWaiting = openCheckIns.length === 0 && needsUpdate.length === 0;

  return (
    <Screen>
      <ScreenHeader
        eyebrow="plans"
        title="Updates"
        subtitle="Answer once, or ignore it — nothing here nags twice."
      />

      {openCheckIns.length > 0 ? (
        <View style={styles.section}>
          <SectionHeader title="Check-ins" meta={openCheckIns.length} />
          <View style={styles.rows}>
            {openCheckIns.map((task, index) => (
              <AnimatedListItem key={task.id} index={index}>
                <View pointerEvents={resolving === task.id ? 'none' : 'auto'} style={resolving === task.id ? styles.busy : undefined}>
                  <CheckInCard
                    task={task}
                    onOpen={() => openTask(task.id)}
                    onFinish={() => void resolve(task.id, 'done', null)}
                    onLater={(minutes) => void resolve(task.id, 'not_yet', minutes)}
                    onMissed={() => void resolve(task.id, 'not_yet', null)}
                  />
                </View>
              </AnimatedListItem>
            ))}
          </View>
        </View>
      ) : null}

      {needsUpdate.length > 0 ? (
        <View style={styles.section}>
          <SectionHeader title="Needs update" meta={needsUpdate.length} />
          <ThemedText type="caption" themeColor="textTertiary">
            Nothing here is chasing you. Open one when you are ready to add an update.
          </ThemedText>
          <View style={styles.rows}>
            {needsUpdate.map((task, index) => (
              <AnimatedListItem key={task.id} index={index}>
                <TaskRow task={task} onPress={() => openTask(task.id)} />
              </AnimatedListItem>
            ))}
          </View>
        </View>
      ) : null}

      {nothingWaiting ? (
        <EmptyState
          icon="checkFilled"
          title="All clear"
          body="Nothing is waiting on you. When a task's time passes, plans asks once — right here."
          actionLabel="Add a reminder"
          onAction={() => router.push('/capture')}
        />
      ) : null}

      <SayWhatIsDone openTask={openTask} onApplied={(summary) => showBanner(summary, 'success')} />

      {recentDone.length > 0 ? (
        <View style={styles.section}>
          <SectionHeader title="Recently done" meta={recentDone.length} />
          <View style={styles.rows}>
            {recentDone.slice(0, 6).map((task, index) => (
              <AnimatedListItem key={task.id} index={index}>
                <TaskRow task={task} onPress={() => openTask(task.id)} />
              </AnimatedListItem>
            ))}
          </View>
        </View>
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  section: {
    gap: Spacing.two,
  },
  rows: {
    gap: Spacing.two,
  },
  busy: {
    opacity: 0.6,
  },
});
