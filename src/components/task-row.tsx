import * as Haptics from 'expo-haptics';
import { Pressable, StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { CategoryChip } from '@/components/ui/chip';
import { Icon } from '@/components/ui/icon';
import { ProgressBar, Surface } from '@/components/ui/surface';
import { categoryMeta } from '@/constants/categories';
import { Radius, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { formatDuration, formatTime } from '@/lib/datetime';
import { stepProgress, type Task } from '@/types';

/**
 * One row on the timeline. It shows everything about a task and nothing more:
 * when, what, which part of life, and how far along it is.
 */
export function TaskRow({
  task,
  onPress,
  onToggleDone,
}: {
  task: Task;
  onPress: () => void;
  onToggleDone?: () => void;
}) {
  const theme = useTheme();
  const meta = categoryMeta(task.category);
  const progress = stepProgress(task);
  const isDone = task.status === 'done';
  const isNeedsUpdate = task.status === 'needs_update';

  const timeLabel = task.hasTime && task.dueAt ? formatTime(task.dueAt) : 'anytime';
  const durationLabel = formatDuration(task.durationMinutes);

  return (
    <Surface style={styles.card} padded={false}>
      <View style={[styles.accentBar, { backgroundColor: isDone ? theme.success : meta.color }]} />

      <Pressable
        onPress={onPress}
        style={({ pressed }) => [styles.pressable, pressed && styles.pressed]}
        accessibilityRole="button"
        accessibilityLabel={`${task.title}, ${timeLabel}`}>
        <View style={styles.timeColumn}>
          <ThemedText type="smallBold" themeColor={task.hasTime ? 'text' : 'textTertiary'} style={styles.timeText}>
            {timeLabel}
          </ThemedText>
          {durationLabel ? (
            <ThemedText type="caption" themeColor="textTertiary">
              {durationLabel}
            </ThemedText>
          ) : null}
        </View>

        <View style={styles.body}>
          <ThemedText
            type="default"
            numberOfLines={2}
            style={[styles.title, isDone && styles.titleDone]}>
            {task.title}
          </ThemedText>

          <View style={styles.metaRow}>
            <CategoryChip category={task.category} />
            {progress.total > 0 ? (
              <>
                <View style={[styles.metaDot, { backgroundColor: theme.rail }]} />
                <ThemedText type="caption" themeColor="textSecondary">
                  {progress.done}/{progress.total} done
                </ThemedText>
              </>
            ) : null}
            {task.kind === 'alarm' ? (
              <>
                <View style={[styles.metaDot, { backgroundColor: theme.rail }]} />
                <View style={styles.inlineIcon}>
                  <Icon name="alarm" size={12} tintColor={theme.warning} />
                  <ThemedText type="caption" style={{ color: theme.warning }}>
                    Alarm
                  </ThemedText>
                </View>
              </>
            ) : null}
            {isNeedsUpdate ? (
              <>
                <View style={[styles.metaDot, { backgroundColor: theme.rail }]} />
                <ThemedText type="caption" style={{ color: theme.warning }}>
                  Needs update
                </ThemedText>
              </>
            ) : null}
          </View>

          {progress.total > 0 ? (
            <View style={styles.progress}>
              <ProgressBar value={progress.done / progress.total} color={isDone ? theme.success : meta.color} />
            </View>
          ) : null}
        </View>

        {onToggleDone && !isDone ? (
          <Pressable
            accessibilityRole="checkbox"
            accessibilityState={{ checked: false }}
            hitSlop={10}
            onPress={() => {
              void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
              onToggleDone();
            }}
            style={({ pressed }) => [styles.checkTarget, { borderColor: meta.color }, pressed && styles.pressed]}
          />
        ) : null}

        {isDone ? (
          <View style={styles.doneMark}>
            <Icon name="checkFilled" size={20} tintColor={theme.success} />
          </View>
        ) : null}
      </Pressable>
    </Surface>
  );
}

const styles = StyleSheet.create({
  card: {
    overflow: 'hidden',
    flexDirection: 'row',
  },
  accentBar: {
    width: 4,
    alignSelf: 'stretch',
  },
  pressable: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.three,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.three - 2,
  },
  pressed: {
    opacity: 0.75,
  },
  timeColumn: {
    width: 58,
    alignItems: 'flex-start',
  },
  timeText: {
    fontVariant: ['tabular-nums'],
  },
  body: {
    flex: 1,
    gap: Spacing.one + 2,
  },
  title: {
    fontWeight: 600,
  },
  titleDone: {
    textDecorationLine: 'line-through',
    opacity: 0.6,
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: Spacing.two,
  },
  metaDot: {
    width: 3,
    height: 3,
    borderRadius: Radius.pill,
  },
  inlineIcon: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.half + 1,
  },
  progress: {
    marginTop: Spacing.half,
    maxWidth: 180,
  },
  checkTarget: {
    width: 24,
    height: 24,
    borderRadius: Radius.pill,
    borderWidth: 2,
  },
  doneMark: {
    width: 24,
    alignItems: 'center',
  },
});
