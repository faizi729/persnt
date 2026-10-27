import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Button } from '@/components/ui/button';
import { CategoryChip } from '@/components/ui/chip';
import { ProgressBar, Surface } from '@/components/ui/surface';
import { Radius, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { formatTime } from '@/lib/datetime';
import { stepProgress, type Task } from '@/types';

/** Minutes from now until `hour:00` today (or tomorrow if that has passed). */
function minutesUntilHour(hour: number): number {
  const target = new Date();
  target.setHours(hour, 0, 0, 0);
  if (target.getTime() <= Date.now()) target.setDate(target.getDate() + 1);
  return Math.max(1, Math.round((target.getTime() - Date.now()) / 60_000));
}

/** Minutes from now until `hour:00` tomorrow morning. */
function minutesUntilTomorrow(hour: number): number {
  const target = new Date();
  target.setDate(target.getDate() + 1);
  target.setHours(hour, 0, 0, 0);
  return Math.max(1, Math.round((target.getTime() - Date.now()) / 60_000));
}

/**
 * "How did it go?" — asked once, and never as an accusation.
 *
 * The three answers all lead somewhere useful: finishing, moving the task to a
 * time that suits, or simply acknowledging it did not happen. Nothing here
 * marks the user as failing, which is the whole point of the design.
 */
export function CheckInCard({
  task,
  onFinish,
  onLater,
  onMissed,
  onOpen,
}: {
  task: Task;
  onFinish: () => void;
  onLater: (minutes: number) => void;
  /** "It didn't happen" — waits in Needs update instead of pestering. */
  onMissed: () => void;
  onOpen: () => void;
}) {
  const theme = useTheme();
  const progress = stepProgress(task);
  const clock = task.hasTime && task.dueAt ? formatTime(task.dueAt) : 'anytime';

  const [choosingTime, setChoosingTime] = useState(false);

  return (
    <Surface style={styles.card}>
      <Pressable onPress={onOpen} style={styles.header}>
        <ThemedText type="default" style={styles.title} numberOfLines={2}>
          {task.title}
        </ThemedText>
        <View style={styles.metaRow}>
          <CategoryChip category={task.category} />
          <ThemedText type="caption" themeColor="textTertiary">
            {clock}
          </ThemedText>
        </View>
      </Pressable>

      {progress.total > 0 ? (
        <View style={styles.progressBlock}>
          <ThemedText type="caption" themeColor="textSecondary">
            {progress.done} of {progress.total} steps done
          </ThemedText>
          <ProgressBar value={progress.done / progress.total} color={theme.accent} />
        </View>
      ) : null}

      <View style={styles.question}>
        <ThemedText type="label" themeColor="textTertiary">
          How did it go?
        </ThemedText>

        {choosingTime ? (
          <>
            <ThemedText type="small" themeColor="textSecondary">
              When would suit you?
            </ThemedText>
            <View style={styles.chips}>
              <Button label="In an hour" variant="secondary" haptic={false} onPress={() => onLater(60)} />
              <Button
                label="Tonight"
                variant="secondary"
                haptic={false}
                onPress={() => onLater(minutesUntilHour(20))}
              />
              <Button
                label="Tomorrow"
                variant="secondary"
                haptic={false}
                onPress={() => onLater(minutesUntilTomorrow(9))}
              />
              <Button label="Back" variant="ghost" haptic={false} onPress={() => setChoosingTime(false)} />
            </View>
          </>
        ) : (
          <>
            <View style={styles.chips}>
              <Button label="I finished it" icon="check" onPress={onFinish} />
              <Button label="Move to later" variant="secondary" haptic={false} onPress={() => setChoosingTime(true)} />
            </View>
            <Pressable onPress={onMissed} hitSlop={8} style={styles.missed}>
              <ThemedText type="caption" themeColor="textTertiary">
                It didn’t happen — leave it for now
              </ThemedText>
            </Pressable>
          </>
        )}
      </View>
    </Surface>
  );
}

const styles = StyleSheet.create({
  card: {
    gap: Spacing.three,
  },
  header: {
    gap: Spacing.two,
  },
  title: {
    fontWeight: 700,
    fontSize: 17,
    lineHeight: 23,
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
  },
  progressBlock: {
    gap: Spacing.two,
  },
  question: {
    gap: Spacing.two,
  },
  chips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: Spacing.two,
  },
  missed: {
    alignSelf: 'flex-start',
    paddingVertical: Spacing.one,
    borderRadius: Radius.pill,
  },
});
