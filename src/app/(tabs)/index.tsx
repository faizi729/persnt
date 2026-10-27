import { useRouter } from 'expo-router';
import { Pressable, StyleSheet, View } from 'react-native';

import { TaskRow } from '@/components/task-row';
import { ThemedText } from '@/components/themed-text';
import { EmptyState } from '@/components/ui/empty-state';
import { Icon } from '@/components/ui/icon';
import { AnimatedListItem, CaptureFab, Screen } from '@/components/ui/screen';
import { ProgressBar, SectionHeader, Surface } from '@/components/ui/surface';
import { Radius, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { formatDate } from '@/lib/datetime';
import { countToday } from '@/lib/selectors';
import { useApp } from '@/providers/app-context';
import { completeTask } from '@/services/tasks';

/**
 * The timeline: one flat, time-ordered list. Categories are labels, there are no
 * priorities, and nothing is hidden behind a filter.
 */
const SUGGESTIONS = [
  'kal subah 9 baje gym jaana hai',
  'call mom at 6',
  'proposal draft karna, file karna, email bhejna',
];

export default function TimelineScreen() {
  const {
    timeline,
    tasks,
    needsUpdate,
    openCheckIns,
    usage,
    settings,
    now,
    notificationsAvailable,
    refresh,
  } = useApp();
  const router = useRouter();
  const theme = useTheme();

  const today = countToday(tasks, now);
  const attention = needsUpdate.length + openCheckIns.length;
  const isEmpty = timeline.length === 0;
  const remaining = Math.max(0, today.total - today.done);
  const progress = today.total > 0 ? today.done / today.total : 0;
  const finished = today.total > 0 && remaining === 0;

  // An empty wrapper would still take up the parent's gap, so it is rendered only
  // when there is actually something to say.
  const hasNotices = !notificationsAvailable || attention > 0 || usage.exhausted;

  const subtitle =
    today.total === 0
      ? 'Nothing scheduled today.'
      : finished
        ? 'Everything on today’s list is done.'
        : `${remaining} left today · ${today.done} of ${today.total} done`;

  return (
    <View collapsable={false} style={styles.root}>
      <Screen reserveFabSpace>
        {/* Brand + date on one line, then the day as the headline. */}
        <View style={styles.header}>
          <View style={styles.brandRow}>
            <View style={styles.brand}>
              <View style={[styles.brandMark, { backgroundColor: theme.accent }]} />
              <ThemedText type="label" themeColor="textTertiary">
                plans
              </ThemedText>
            </View>
            <ThemedText type="label" themeColor="textTertiary">
              {formatDate(now)}
            </ThemedText>
          </View>

          <ThemedText type="display">Today</ThemedText>
          <ThemedText type="small" themeColor="textSecondary">
            {subtitle}
          </ThemedText>
        </View>

        {/* At-a-glance progress, only once there is something to track. */}
        {today.total > 0 ? (
          <Surface style={styles.summary}>
            <View style={styles.summaryRow}>
              <ThemedText type="label" themeColor="textTertiary">
                Today’s progress
              </ThemedText>
              <ThemedText type="caption" themeColor="textSecondary">
                {today.done} of {today.total}
              </ThemedText>
            </View>
            <ProgressBar value={progress} color={finished ? theme.success : theme.accent} />
          </Surface>
        ) : null}

        {/* Notices that need a decision, grouped so they never out-shout the list. */}
        {hasNotices ? (
          <View style={styles.notices}>
            {!notificationsAvailable ? (
              <Surface style={styles.notice}>
                <Icon name="warning" size={20} tintColor={theme.warning} />
                <View style={styles.noticeText}>
                  <ThemedText type="smallBold">Reminders cannot be scheduled in this build</ThemedText>
                  <ThemedText type="caption" themeColor="textSecondary">
                    Expo Go has no notifications module, so reminders cannot fire. Run “npx expo run:android” and
                    install that build.
                  </ThemedText>
                </View>
                <ThemedText
                  type="smallBold"
                  style={{ color: theme.accent }}
                  onPress={() => router.push('/(tabs)/settings')}>
                  Details
                </ThemedText>
              </Surface>
            ) : null}

            {attention > 0 ? (
              <Surface variant="accent" style={styles.notice}>
                <Icon name="inbox" size={20} tintColor={theme.accent} />
                <View style={styles.noticeText}>
                  <ThemedText type="smallBold">
                    {attention === 1 ? '1 thing needs an answer' : `${attention} things need an answer`}
                  </ThemedText>
                  <ThemedText type="caption" themeColor="textSecondary">
                    Check-ins and tasks waiting on an update.
                  </ThemedText>
                </View>
                <ThemedText
                  type="smallBold"
                  style={{ color: theme.accent }}
                  onPress={() => router.push('/(tabs)/updates')}>
                  Open
                </ThemedText>
              </Surface>
            ) : null}

            {usage.exhausted ? (
              <Surface style={styles.quota}>
                <Icon name="sparkles" size={17} tintColor={theme.warning} />
                <ThemedText type="caption" themeColor="textSecondary" style={styles.quotaText}>
                  {settings.pro
                    ? `Fair-use limit reached for today (${usage.limit} AI entries).`
                    : `All ${usage.limit} free AI entries used today. Typing still works.`}
                </ThemedText>
              </Surface>
            ) : null}
          </View>
        ) : null}

        {isEmpty ? (
          <View style={styles.emptyBlock}>
            <EmptyState
              icon={finished ? 'checkFilled' : 'mic'}
              title={finished ? 'That is today, done' : 'Nothing on the list yet'}
              body={
                finished
                  ? 'Every task on today’s list is finished. Add something for later, or enjoy the quiet.'
                  : 'Say it or type it in any language — one sentence can become several reminders.'
              }
            />

            {finished ? null : (
              <View style={styles.suggestions}>
                <ThemedText type="label" themeColor="textTertiary">
                  Try saying
                </ThemedText>
                {SUGGESTIONS.map((example) => (
                  <Pressable
                    key={example}
                    accessibilityRole="button"
                    onPress={() => router.push({ pathname: '/capture', params: { prefill: example } })}
                    style={({ pressed }) => [
                      styles.suggestion,
                      { backgroundColor: theme.backgroundElement },
                      pressed && styles.suggestionPressed,
                    ]}>
                    <Icon name="mic" size={14} tintColor={theme.textTertiary} />
                    <ThemedText type="small" themeColor="textSecondary" style={styles.suggestionText}>
                      “{example}”
                    </ThemedText>
                    <Icon name="chevron" size={13} tintColor={theme.textTertiary} />
                  </Pressable>
                ))}
              </View>
            )}
          </View>
        ) : (
          timeline.map((section) => (
            <View key={section.key} style={styles.section}>
              <SectionHeader
                title={section.title}
                meta={section.meta}
                tone={section.key === 'overdue' ? 'warning' : 'default'}
              />
              <View style={styles.rows}>
                {section.tasks.map((task, index) => (
                  <AnimatedListItem key={task.id} index={index}>
                    <TaskRow
                      task={task}
                      onPress={() => router.push(`/task/${task.id}`)}
                      onToggleDone={() => {
                        void completeTask(task.id).then(refresh);
                      }}
                    />
                  </AnimatedListItem>
                ))}
              </View>
            </View>
          ))
        )}
      </Screen>

      <CaptureFab label={isEmpty ? 'Add a reminder' : 'Say or type'} />
    </View>
  );
}
const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  header: {
    gap: Spacing.one,
  },
  brandRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: Spacing.one,
  },
  brand: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.one + 2,
  },
  brandMark: {
    width: 7,
    height: 7,
    borderRadius: Radius.pill,
  },
  summary: {
    gap: Spacing.two,
    paddingVertical: Spacing.three - 2,
  },
  summaryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  notices: {
    gap: Spacing.two + 2,
  },
  notice: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Spacing.three,
  },
  noticeText: {
    flex: 1,
    gap: Spacing.half,
  },
  quota: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    borderRadius: Radius.medium,
    paddingVertical: Spacing.two,
    paddingHorizontal: Spacing.three,
  },
  quotaText: {
    flex: 1,
  },
  section: {
    gap: Spacing.two,
  },
  rows: {
    gap: Spacing.two + 2,
  },
  emptyBlock: {
    gap: Spacing.four,
  },
  suggestions: {
    gap: Spacing.one + 2,
    paddingHorizontal: Spacing.one,
  },
  suggestion: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two + 2,
    borderRadius: Radius.medium,
  },
  suggestionPressed: {
    opacity: 0.7,
  },
  suggestionText: {
    flex: 1,
  },
});
