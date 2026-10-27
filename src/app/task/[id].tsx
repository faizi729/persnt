import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Alert, StyleSheet, TextInput, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Button, IconButton } from '@/components/ui/button';
import { CategoryChip, Pill } from '@/components/ui/chip';
import { EmptyState } from '@/components/ui/empty-state';
import { Icon } from '@/components/ui/icon';
import { Screen } from '@/components/ui/screen';
import { Divider, ProgressBar, SectionHeader, Surface } from '@/components/ui/surface';
import { Radius, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { formatDuration, formatWhen, toDateKey, DAY_MS } from '@/lib/datetime';
import { useApp } from '@/providers/app-context';
import {
  addStep,
  completeTask,
  deleteTaskById,
  reopenTask,
  rescheduleTask,
  snoozeTask,
  toggleStep,
  updateTaskFields,
} from '@/services/tasks';

/**
 * The full picture for one reminder. Editing is deliberately shallow: a title,
 * a time, and the steps. Everything else is decided by what you said.
 */
export default function TaskDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { tasks, refresh, showBanner, ready, now } = useApp();
  const theme = useTheme();

  const task = tasks.find((entry) => entry.id === id) ?? null;
  const [newStep, setNewStep] = useState('');

  if (!task) {
    return (
      <Screen scroll={false}>
        <View style={styles.topBar}>
          <IconButton name="chevron" size={20} onPress={() => router.back()} style={styles.backIcon} />
        </View>
        <EmptyState
          icon={ready ? 'help' : 'timer'}
          title={ready ? 'This reminder is gone' : 'Loading…'}
          body={ready ? 'It may have been deleted or completed and cleared.' : 'One moment.'}
          actionLabel={ready ? 'Back to the timeline' : undefined}
          onAction={() => router.back()}
        />
      </Screen>
    );
  }

  const isDone = task.status === 'done';
  const progress = task.steps.length > 0 ? task.steps.filter((step) => step.done).length / task.steps.length : 0;

  const run = async (action: () => Promise<void>, message: string, tone: 'info' | 'success' | 'warning' = 'success') => {
    await action();
    await refresh();
    showBanner(message, tone);
  };

  const confirmDelete = () => {
    Alert.alert('Delete this reminder?', `“${task.title}” and its notifications will be removed.`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: () => {
          void (async () => {
            await deleteTaskById(task.id);
            await refresh();
            router.back();
            showBanner('Reminder deleted.', 'info');
          })();
        },
      },
    ]);
  };

  return (
    <Screen>
      <View style={styles.topBar}>
        <IconButton name="close" size={20} onPress={() => router.back()} />
        <View style={styles.topMeta}>
          <CategoryChip category={task.category} />
          {task.kind === 'alarm' ? <Pill tone="warning">Alarm</Pill> : null}
          {isDone ? <Pill tone="success">Done</Pill> : null}
          {task.status === 'needs_update' ? <Pill tone="warning">Needs update</Pill> : null}
        </View>
        <IconButton name="trash" size={18} onPress={confirmDelete} />
      </View>

      <TextInput
        value={task.title}
        onChangeText={(value) => void updateTaskFields(task.id, { title: value.slice(0, 160) })}
        style={[styles.title, { color: theme.text }]}
        multiline
      />

      <ThemedText type="small" themeColor="textSecondary">
        {task.dueAt ? formatWhen(task.dueAt, task.hasTime) : 'No date'} · reminded {task.reminderLeadMinutes} min before
        {task.calendarEventId ? ' · in your calendar' : ''}
      </ThemedText>

      {/* Steps */}
      {task.steps.length > 0 ? (
        <View style={styles.section}>
          <SectionHeader
            title="Steps"
            meta={`${task.steps.filter((step) => step.done).length}/${task.steps.length} done`}
          />
          <Surface style={styles.stepsCard} padded={false}>
            <View style={styles.progressWrap}>
              <ProgressBar value={progress} color={theme.accent} />
            </View>

            {task.steps.map((step, index) => (
              <View key={step.id}>
                {index > 0 ? <Divider /> : null}
                <View style={styles.stepRow}>
                  <IconButton
                    name={step.done ? 'checkFilled' : 'check'}
                    size={18}
                    tintColor={step.done ? theme.success : theme.textTertiary}
                    onPress={() => void run(() => toggleStep(task.id, step.id), step.done ? 'Step reopened.' : 'Step done.')}
                  />
                  <ThemedText
                    type="small"
                    themeColor={step.done ? 'textTertiary' : 'text'}
                    style={[styles.stepTitle, step.done && styles.stepDone]}>
                    {step.title}
                  </ThemedText>
                </View>
              </View>
            ))}
          </Surface>
          <ThemedText type="caption" themeColor="textTertiary">
            Steps can be done in any order. Completed steps never remind you again.
          </ThemedText>
        </View>
      ) : null}

      {/* Add a step */}
      <View style={styles.section}>
        <SectionHeader title={task.steps.length > 0 ? 'Add a step' : 'Make it multi-step'} />
        <View style={[styles.addStepRow, { borderColor: theme.border }]}>
          <TextInput
            value={newStep}
            onChangeText={setNewStep}
            placeholder="e.g. get approval"
            placeholderTextColor={theme.textTertiary}
            style={[styles.addStepInput, { color: theme.text }]}
            onSubmitEditing={() => {
              const title = newStep.trim();
              if (!title) return;
              setNewStep('');
              void run(() => addStep(task.id, title), 'Step added.');
            }}
          />
          <Button
            label="Add"
            variant="secondary"
            haptic={false}
            disabled={!newStep.trim()}
            onPress={() => {
              const title = newStep.trim();
              if (!title) return;
              setNewStep('');
              void run(() => addStep(task.id, title), 'Step added.');
            }}
          />
        </View>
      </View>

      {/* Move it */}
      {!isDone ? (
        <View style={styles.section}>
          <SectionHeader title="Move it" />
          <Surface style={styles.moveCard}>
            <View style={styles.buttonRow}>
              <Button
                label="Today"
                variant="secondary"
                haptic={false}
                onPress={() => void run(() => rescheduleTask(task.id, toDateKey(now)), 'Moved to today.', 'info')}
              />
              <Button
                label="Tomorrow"
                variant="secondary"
                haptic={false}
                onPress={() => void run(() => rescheduleTask(task.id, toDateKey(now + DAY_MS)), 'Moved to tomorrow.', 'info')}
              />
              <Button
                label="Next week"
                variant="secondary"
                haptic={false}
                onPress={() => void run(() => rescheduleTask(task.id, toDateKey(now + 7 * DAY_MS)), 'Moved a week out.', 'info')}
              />
            </View>

            <View style={styles.buttonRow}>
              <Button label="Snooze 10 min" variant="ghost" icon="snooze" haptic={false} onPress={() => void run(() => snoozeTask(task.id, 10), 'Snoozed 10 minutes.', 'info')} />
              <Button label="Snooze 1 hour" variant="ghost" icon="snooze" haptic={false} onPress={() => void run(() => snoozeTask(task.id, 60), 'Snoozed an hour.', 'info')} />
            </View>
          </Surface>
        </View>
      ) : null}

      {/* What you said */}
      {task.rawInput || task.notes ? (
        <View style={styles.section}>
          <SectionHeader title="What you said" />
          <Surface style={styles.saidCard}>
            {task.rawInput ? (
              <ThemedText type="small" themeColor="textSecondary">
                “{task.rawInput}”
              </ThemedText>
            ) : null}
            {task.notes ? (
              <View style={styles.noteRow}>
                <Icon name="idea" size={15} tintColor={theme.textTertiary} />
                <ThemedText type="caption" themeColor="textTertiary" style={styles.noteText}>
                  {task.notes}
                </ThemedText>
              </View>
            ) : null}
          </Surface>
        </View>
      ) : null}

      {/* Finish it */}
      <View style={styles.section}>
        <SectionHeader title="Finish it" />
        <Surface style={styles.finishCard}>
          {isDone ? (
            <>
              <ThemedText type="small" themeColor="textSecondary">
                Completed {task.completedAt ? formatWhen(task.completedAt, true) : ''}
              </ThemedText>
              <Button
                label="Put it back on the list"
                variant="secondary"
                icon="repeat"
                onPress={() => void run(() => reopenTask(task.id), 'Reopened.', 'info')}
              />
            </>
          ) : (
            <>
              <Button
                label={task.steps.length > 0 ? 'Mark every step done' : 'Mark done'}
                icon="check"
                size="large"
                onPress={() => void run(() => completeTask(task.id), 'Marked done.')}
              />
              <Button
                label="Not done — keep it open"
                variant="secondary"
                onPress={() => void run(() => reopenTask(task.id), 'Left open.', 'info')}
              />
            </>
          )}
        </Surface>
      </View>

      <ThemedText type="caption" themeColor="textTertiary">
        Added from {task.source === 'voice' ? 'your voice' : task.source === 'text' ? 'typed text' : 'a quick edit'}
        {task.durationMinutes ? ` · ${formatDuration(task.durationMinutes)} long` : ''}
      </ThemedText>
    </Screen>
  );
}

const styles = StyleSheet.create({
  section: {
    gap: Spacing.two,
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.two,
  },
  topMeta: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    flexWrap: 'wrap',
    gap: Spacing.two,
  },
  backIcon: {
    transform: [{ rotate: '180deg' }],
  },
  title: {
    fontSize: 26,
    lineHeight: 32,
    fontWeight: '700',
    padding: 0,
  },
  stepsCard: {
    gap: 0,
  },
  progressWrap: {
    paddingHorizontal: Spacing.three,
    paddingTop: Spacing.three,
    paddingBottom: Spacing.two,
  },
  stepRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
  },
  stepTitle: {
    flex: 1,
  },
  stepDone: {
    textDecorationLine: 'line-through',
  },
  addStepRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: Radius.pill,
    paddingLeft: Spacing.three,
    paddingRight: Spacing.one,
    paddingVertical: Spacing.half,
  },
  addStepInput: {
    flex: 1,
    fontSize: 15,
    paddingVertical: Spacing.two,
  },
  moveCard: {
    gap: Spacing.two,
  },
  buttonRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.two,
  },
  saidCard: {
    gap: Spacing.two,
  },
  noteRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Spacing.two,
  },
  noteText: {
    flex: 1,
  },
  finishCard: {
    gap: Spacing.two,
  },
});
