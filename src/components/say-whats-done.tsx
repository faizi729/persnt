import { useState } from 'react';
import { ActivityIndicator, StyleSheet, TextInput, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Button } from '@/components/ui/button';
import { Icon } from '@/components/ui/icon';
import { Surface } from '@/components/ui/surface';
import { VoiceInput } from '@/components/voice-input';
import { Radius, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { env } from '@/lib/env';
import { useApp } from '@/providers/app-context';
import { applyInterpretation, type InterpretCandidate } from '@/services/ai-actions';
import { interpretUtterance } from '@/services/api/ai';
import { describeError } from '@/services/api/client';
import { consumeAiEntry, quotaMessage } from '@/services/entitlements';
import type { InterpretResponse } from '@/types';

/**
 * Milestone tracking by speaking.
 *
 * When a sentence could match two tasks, the app never guesses: it shows the
 * candidates and asks for one tap. Everything else is applied silently.
 */
export function SayWhatIsDone({
  openTask,
  onApplied,
}: {
  openTask: (taskId: string) => void;
  onApplied: (summary: string) => void;
}) {
  const { activeTasks, settings, usage, refresh, showBanner } = useApp();
  const theme = useTheme();

  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState<{ result: InterpretResponse; candidates: InterpretCandidate[] } | null>(null);

  const apply = async (utterance: string, confirm?: { taskId: string; base: InterpretResponse }) => {
    const trimmed = utterance.trim();
    if (!trimmed || busy) return;

    if (!confirm && usage.exhausted) {
      showBanner(quotaMessage(usage, settings.pro), 'warning');
      return;
    }

    setBusy(true);
    setPending(null);

    try {
      const result: InterpretResponse = confirm
        ? { ...confirm.base, taskId: confirm.taskId, confidence: 1, candidates: [], needsConfirmation: false }
        : await interpretUtterance(trimmed, activeTasks);

      if (!confirm) {
        const quota = await consumeAiEntry(settings.pro);
        if (quota.exhausted) showBanner(quotaMessage(quota, settings.pro), 'info');
      }

      const outcome = await applyInterpretation(result, activeTasks);
      await refresh();

      if (outcome.applied) {
        setText('');
        onApplied(outcome.summary);
        return;
      }

      if (outcome.needsConfirmation) {
        setPending({ result, candidates: outcome.candidates });
        return;
      }

      showBanner(outcome.summary, 'warning');
    } catch (error) {
      showBanner(describeError(error), 'danger');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Surface style={styles.card}>
      <View style={styles.heading}>
        <Icon name="wand" size={18} tintColor={theme.accent} />
        <View style={styles.headingText}>
          <ThemedText type="smallBold">Say what&apos;s done</ThemedText>
          <ThemedText type="caption" themeColor="textSecondary">
            “drafting is done, sending is left” · “push the email to Monday”
          </ThemedText>
        </View>
      </View>

      <VoiceInput
        size={92}
        disabled={busy}
        hint="Tap to speak"
        onTranscript={(transcript) => void apply(transcript)}
        onError={(message) => showBanner(message, 'danger')}
      />

      <View style={[styles.inputRow, { borderColor: theme.border }]}>
        <TextInput
          value={text}
          onChangeText={setText}
          placeholder="…or type it"
          placeholderTextColor={theme.textTertiary}
          style={[styles.input, { color: theme.text }]}
          multiline
          editable={!busy}
          onSubmitEditing={() => void apply(text)}
        />
        {busy ? (
          <ActivityIndicator size="small" color={theme.accent} />
        ) : (
          <Button label="Apply" onPress={() => void apply(text)} disabled={!text.trim()} haptic={false} />
        )}
      </View>

      {pending ? (
        <View style={styles.confirmBlock}>
          <ThemedText type="caption" themeColor="textSecondary">
            Which one did you mean?
          </ThemedText>

          {pending.candidates.map((candidate) => (
            <Button
              key={candidate.taskId}
              label={candidate.title}
              variant="secondary"
              haptic={false}
              onPress={() => {
                void apply(pending.result.reply || 'apply', { taskId: candidate.taskId, base: pending.result });
                openTask(candidate.taskId);
              }}
            />
          ))}

          <Button label="None of these" variant="ghost" haptic={false} onPress={() => setPending(null)} />
        </View>
      ) : null}

      {env.paywallEnabled ? (
        <ThemedText type="caption" themeColor="textTertiary">
          {quotaMessage(usage, settings.pro)}
        </ThemedText>
      ) : null}
    </Surface>
  );
}

const styles = StyleSheet.create({
  card: {
    gap: Spacing.three,
  },
  heading: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
  },
  headingText: {
    flex: 1,
    gap: Spacing.half,
  },
  inputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: Radius.medium,
    paddingHorizontal: Spacing.two,
    paddingVertical: Spacing.one,
  },
  input: {
    flex: 1,
    fontSize: 15,
    lineHeight: 20,
    maxHeight: 96,
    paddingVertical: Spacing.two,
  },
  confirmBlock: {
    gap: Spacing.two,
  },
});
