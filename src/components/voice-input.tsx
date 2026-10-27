import { useEffect, useRef } from 'react';
import { StyleSheet, View } from 'react-native';

import { MicButton } from '@/components/mic-button';
import { ThemedText } from '@/components/themed-text';
import { Icon } from '@/components/ui/icon';
import { Spacing } from '@/constants/theme';
import { useRecorder } from '@/hooks/use-recorder';
import { useTheme } from '@/hooks/use-theme';
import { devLog } from '@/lib/env';

function formatSeconds(total: number): string {
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  return `${minutes}:${String(seconds).padStart(2, '0')}`;
}

/**
 * The microphone plus its feedback. Shared by the capture sheet and the
 * "say what's done" flow so the two behave identically.
 */
export function VoiceInput({
  onTranscript,
  onError,
  size = 148,
  hint,
  disabled = false,
  autoStart = false,
}: {
  onTranscript: (text: string, languageCode: string | null) => void;
  onError: (message: string) => void;
  size?: number;
  hint?: string;
  disabled?: boolean;
  /** Start listening on mount — used by deep links and the home-screen widget. */
  autoStart?: boolean;
}) {
  const theme = useTheme();
  const recorder = useRecorder({ onTranscript, onError });
  const start = recorder.start;

  // One attempt per mount: a re-render, or the user stopping, must never open
  // the microphone again on its own.
  const autoStarted = useRef(false);

  useEffect(() => {
    if (!autoStart || disabled || autoStarted.current) return;
    autoStarted.current = true;
    devLog('voice: listening started by the entry point');
    void start();
  }, [autoStart, disabled, start]);

  return (
    <View style={styles.container}>
      <MicButton
        recording={recorder.isRecording}
        busy={recorder.isBusy}
        size={size}
        disabled={disabled || recorder.isBusy}
        onPress={recorder.toggle}
      />

      <View style={styles.status}>
        {recorder.isRecording ? (
          <>
            <View style={[styles.liveDot, { backgroundColor: theme.danger }]} />
            <ThemedText type="smallBold" style={{ color: theme.danger }}>
              Listening… {formatSeconds(recorder.seconds)}
            </ThemedText>
            <ThemedText type="caption" themeColor="textTertiary">
              stops at {formatSeconds(recorder.remainingSeconds)} left
            </ThemedText>
          </>
        ) : recorder.isBusy ? (
          <>
            <Icon name="sparkles" size={15} tintColor={theme.accent} />
            <ThemedText type="smallBold" style={{ color: theme.accent }}>
              Writing it down…
            </ThemedText>
          </>
        ) : (
          <ThemedText type="small" themeColor="textSecondary">
            {hint ?? 'Tap and talk. Hindi, English, or a mix.'}
          </ThemedText>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    alignItems: 'center',
    gap: Spacing.three,
  },
  status: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: Spacing.two,
    minHeight: 22,
  },
  liveDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
});
