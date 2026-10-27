import { router, useLocalSearchParams } from 'expo-router';
import { useRef, useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ThemedText } from '@/components/themed-text';
import { Button, IconButton } from '@/components/ui/button';
import { CategoryChip } from '@/components/ui/chip';
import { Icon } from '@/components/ui/icon';
import { Surface } from '@/components/ui/surface';
import { VoiceInput } from '@/components/voice-input';
import { Radius, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { combineLocal, formatWhen } from '@/lib/datetime';
import { devLog, env } from '@/lib/env';
import { useApp } from '@/providers/app-context';
import { isUsableDraft, parseText } from '@/services/api/ai';
import { describeError } from '@/services/api/client';
import { consumeAiEntry, quotaMessage } from '@/services/entitlements';
import { createTasksFromDrafts } from '@/services/tasks';
import type { TaskDraft } from '@/types';

/**
 * The one input for everything.
 *
 * Speaking and typing land in the same place, and the parsed result is always
 * shown for confirmation before it becomes real — you never end up with a
 * reminder you did not agree to.
 */
export default function CaptureScreen() {
  const { settings, usage, refresh, showBanner } = useApp();
  const theme = useTheme();
  const insets = useSafeAreaInsets();

  // A tapped example on the Today screen arrives here pre-filled and editable.
  // `listen=1` comes from an entry point outside the app (deep link, widget):
  // open with the microphone already running.
  const { prefill, listen } = useLocalSearchParams<{ prefill?: string; listen?: string }>();

  const [text, setText] = useState(typeof prefill === 'string' ? prefill : '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [preview, setPreview] = useState<{ drafts: TaskDraft[]; note: string; language: string | null } | null>(null);
  const usedVoice = useRef(false);

  const parse = async (input: string, source: 'text' | 'voice') => {
    const trimmed = input.trim();
    if (!trimmed || busy) return;

    if (usage.exhausted) {
      setError(quotaMessage(usage, settings.pro));
      return;
    }

    setBusy(true);
    setError(null);
    setPreview(null);
    usedVoice.current = source === 'voice';

    try {
      const result = await parseText(trimmed, { source });
      const quota = await consumeAiEntry(settings.pro);

      const drafts = result.tasks.filter(isUsableDraft);
      if (drafts.length === 0) {
        devLog('capture: model returned no usable draft', { returned: result.tasks.length });
        setError('I could not find a reminder in that. Try naming the thing and the time, like “call mom at 6”.');
        return;
      }

      devLog('capture: preview ready', {
        drafts: drafts.length,
        titles: drafts.map((draft) => draft.title),
        language: result.language,
      });
      setPreview({ drafts, note: result.assistantNote, language: result.language });
      if (quota.exhausted) showBanner(quotaMessage(quota, settings.pro), 'info');
    } catch (cause) {
      devLog('capture: parse failed', { message: describeError(cause) });
      setError(describeError(cause));
    } finally {
      setBusy(false);
    }
  };

  const commit = async () => {
    if (!preview || busy) return;
    setBusy(true);
    setError(null);

    try {
      const result = await createTasksFromDrafts(preview.drafts, {
        source: usedVoice.current ? 'voice' : 'text',
        rawInput: text.trim() || null,
      });

      await refresh();
      router.back();

      if (result.created.length === 1) showBanner(`Added “${result.created[0]?.title ?? 'reminder'}”.`, 'success');
      else showBanner(`Added ${result.created.length} reminders.`, 'success');

      if (result.skippedDuplicates > 0) {
        showBanner(`Skipped ${result.skippedDuplicates} duplicate${result.skippedDuplicates > 1 ? 's' : ''}.`, 'info');
      }

      for (const outcome of result.alarmOutcomes) {
        showBanner(outcome.message, outcome.result === 'failed' ? 'warning' : 'info');
      }
    } catch (cause) {
      setError(describeError(cause));
    } finally {
      setBusy(false);
    }
  };

  const removeDraft = (index: number) => {
    setPreview((current) => {
      if (!current) return null;
      const drafts = current.drafts.filter((_, position) => position !== index);
      return drafts.length === 0 ? null : { ...current, drafts };
    });
  };

  const renameDraft = (index: number, title: string) => {
    setPreview((current) => {
      if (!current) return null;
      const drafts = current.drafts.map((draft, position) => (position === index ? { ...draft, title } : draft));
      return { ...current, drafts };
    });
  };

  return (
    <KeyboardAvoidingView
      style={[styles.root, { backgroundColor: theme.card }]}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <View style={[styles.header, { paddingTop: insets.top + Spacing.two, borderColor: theme.border }]}>
        <View style={styles.grabberWrap}>
          <View style={[styles.grabber, { backgroundColor: theme.rail }]} />
        </View>
        <View style={styles.headerRow}>
          <View style={styles.headerText}>
            <ThemedText type="subtitle">Add a reminder</ThemedText>
            <ThemedText type="caption" themeColor="textSecondary">
              Say it, or type it. One sentence can become several reminders.
            </ThemedText>
          </View>
          <IconButton name="close" appeareance="tinted" onPress={() => router.back()} />
        </View>
      </View>

      <ScrollView
        style={styles.scroll}
        contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + Spacing.five }]}
        keyboardShouldPersistTaps="handled">
        <VoiceInput
          size={124}
          disabled={busy}
          autoStart={listen === '1'}
          onTranscript={(transcript) => {
            devLog('capture: transcript received from voice', { chars: transcript.length, transcript });
            setText(transcript);
            void parse(transcript, 'voice');
          }}
          onError={setError}
        />

        <View style={[styles.inputCard, { borderColor: theme.border, backgroundColor: theme.background }]}>
          <TextInput
            value={text}
            onChangeText={setText}
            placeholder="e.g. kal subah 9 baje gym, aur mummy ko 6 baje call karna"
            placeholderTextColor={theme.textTertiary}
            multiline
            style={[styles.input, { color: theme.text }]}
            editable={!busy}
          />
          <View style={styles.inputActions}>
            {env.paywallEnabled ? (
              <ThemedText type="caption" themeColor="textTertiary" style={styles.hint}>
                {quotaMessage(usage, settings.pro)}
              </ThemedText>
            ) : (
              // Keeps the action row's spacing while the counter is hidden.
              <View style={styles.hint} />
            )}
            <Button
              label={preview ? 'Re-read' : 'Read it'}
              icon="sparkles"
              onPress={() => void parse(text, 'text')}
              disabled={!text.trim()}
              loading={busy}
              haptic={false}
            />
          </View>
        </View>

        {error ? (
          <Surface style={styles.error}>
            <Icon name="warning" size={17} tintColor={theme.danger} />
            <ThemedText type="small" style={[styles.errorText, { color: theme.danger }]}>
              {error}
            </ThemedText>
          </Surface>
        ) : null}

        {preview ? (
          <View style={styles.preview}>
            <View style={styles.previewHeader}>
              <ThemedText type="label" themeColor="textTertiary">
                {preview.drafts.length === 1 ? '1 reminder found' : `${preview.drafts.length} reminders found`}
              </ThemedText>
              {preview.language ? (
                <ThemedText type="caption" themeColor="textTertiary">
                  {preview.language}
                </ThemedText>
              ) : null}
            </View>

            {preview.note ? (
              <ThemedText type="caption" themeColor="textSecondary">
                {preview.note}
              </ThemedText>
            ) : null}

            {preview.drafts.map((draft, index) => (
              <Surface key={`${draft.title}-${index}`} style={styles.draft}>
                <View style={styles.draftTop}>
                  <View style={styles.draftText}>
                    <TextInput
                      value={draft.title}
                      onChangeText={(value) => renameDraft(index, value)}
                      style={[styles.draftTitle, { color: theme.text }]}
                      multiline
                    />
                    <View style={styles.draftMeta}>
                      <CategoryChip category={draft.category} compact />
                      <ThemedText type="caption" themeColor="textTertiary">
                        {draft.date ? formatWhen(combineLocal(draft.date, draft.time), Boolean(draft.time)) : 'No date'}
                      </ThemedText>
                      {draft.steps.length > 0 ? (
                        <ThemedText type="caption" themeColor="textTertiary">
                          · {draft.steps.length} steps
                        </ThemedText>
                      ) : null}
                      {draft.isAlarm ? (
                        <ThemedText type="caption" style={{ color: theme.warning }}>
                          · Alarm
                        </ThemedText>
                      ) : null}
                    </View>
                  </View>
                  <IconButton name="trash" size={17} onPress={() => removeDraft(index)} />
                </View>

                {draft.steps.length > 0 ? (
                  <View style={styles.steps}>
                    {draft.steps.map((step, position) => (
                      <ThemedText key={`${step}-${position}`} type="caption" themeColor="textSecondary">
                        {position + 1}. {step}
                      </ThemedText>
                    ))}
                  </View>
                ) : null}
              </Surface>
            ))}

            <Button
              label={preview.drafts.length === 1 ? 'Add it' : `Add all ${preview.drafts.length}`}
              icon="check"
              size="large"
              loading={busy}
              onPress={() => void commit()}
            />
          </View>
        ) : null}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  header: {
    paddingHorizontal: Spacing.three,
    paddingBottom: Spacing.two,
    borderBottomWidth: StyleSheet.hairlineWidth,
    gap: Spacing.two,
  },
  grabberWrap: {
    alignItems: 'center',
  },
  grabber: {
    width: 40,
    height: 4,
    borderRadius: Radius.pill,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Spacing.three,
  },
  headerText: {
    flex: 1,
    gap: Spacing.half,
  },
  scroll: {
    flex: 1,
  },
  content: {
    padding: Spacing.three,
    gap: Spacing.four,
  },
  inputCard: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: Radius.large,
    padding: Spacing.three,
    gap: Spacing.three,
  },
  input: {
    fontSize: 16,
    lineHeight: 22,
    minHeight: 76,
    textAlignVertical: 'top',
  },
  inputActions: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.two,
  },
  hint: {
    flex: 1,
  },
  error: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
  },
  errorText: {
    flex: 1,
  },
  preview: {
    gap: Spacing.three,
  },
  previewHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  draft: {
    gap: Spacing.two,
  },
  draftTop: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Spacing.two,
  },
  draftText: {
    flex: 1,
    gap: Spacing.one,
  },
  draftTitle: {
    fontSize: 16,
    fontWeight: '600',
    lineHeight: 22,
    padding: 0,
  },
  draftMeta: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: Spacing.two,
  },
  steps: {
    gap: Spacing.half,
    paddingLeft: Spacing.two,
  },
});
