import { RecordingPresets, requestRecordingPermissionsAsync, setAudioModeAsync, useAudioRecorder, useAudioRecorderState } from 'expo-audio';
import { useCallback, useEffect, useRef, useState } from 'react';

import { devLog } from '@/lib/env';
import { transcribeRecording } from '@/services/api/ai';
import { describeError, isApiError } from '@/services/api/client';

/**
 * Sarvam's synchronous speech-to-text endpoint accepts up to 30 seconds of
 * audio, so recording stops itself just before that — with a visible countdown,
 * because a silent cut-off feels like a bug.
 */
export const MAX_RECORDING_SECONDS = 28;

export type RecorderPhase = 'idle' | 'recording' | 'transcribing';

export function useRecorder(options: {
  onTranscript: (text: string, languageCode: string | null) => void;
  onError: (message: string) => void;
}) {
  const { onTranscript, onError } = options;

  const recorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);
  const recorderState = useAudioRecorderState(recorder, 200);
  const [phase, setPhase] = useState<RecorderPhase>('idle');

  const stopping = useRef(false);
  const handlers = useRef({ onTranscript, onError });

  // Keep the latest callbacks available to the async stop() without making it a
  // dependency of every render (and without touching a ref during render).
  useEffect(() => {
    handlers.current = { onTranscript, onError };
  }, [onTranscript, onError]);

  const stop = useCallback(async () => {
    if (stopping.current) return;
    stopping.current = true;

    try {
      await recorder.stop();
      const uri = recorder.uri;
      await setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true });

      if (!uri) {
        devLog('recording: no file was produced');
        throw new Error('That recording could not be saved. Please try again.');
      }

      devLog('recording: stopped, uploading for transcription', { uri, maxSeconds: MAX_RECORDING_SECONDS });

      setPhase('transcribing');
      const result = await transcribeRecording(uri);
      devLog('recording: transcript handed to the screen', { chars: result.transcript.length });
      handlers.current.onTranscript(result.transcript, result.languageCode);
    } catch (error) {
      devLog(
        'recording: failed',
        isApiError(error)
          ? { code: error.code, status: error.status, message: error.message, cause: error.cause }
          : { message: describeError(error) },
      );
      handlers.current.onError(describeError(error));
    } finally {
      setPhase('idle');
      stopping.current = false;
    }
  }, [recorder]);

  const start = useCallback(async () => {
    if (phase !== 'idle') return;

    try {
      const permission = await requestRecordingPermissionsAsync();
      if (!permission.granted) {
        handlers.current.onError('plans needs the microphone to hear you. You can always type instead.');
        return;
      }

      await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
      await recorder.prepareToRecordAsync();
      recorder.record();
      setPhase('recording');
      devLog('recording: started', { maxSeconds: MAX_RECORDING_SECONDS });
    } catch (error) {
      setPhase('idle');
      handlers.current.onError(describeError(error));
    }
  }, [phase, recorder]);

  const toggle = useCallback(() => {
    if (phase === 'recording') void stop();
    else void start();
  }, [phase, start, stop]);

  // The hard stop at the length limit. A timer rather than a state check keeps
  // the moment of stopping out of the render pass.
  useEffect(() => {
    if (phase !== 'recording') return;

    const timer = setTimeout(() => void stop(), MAX_RECORDING_SECONDS * 1000);
    return () => clearTimeout(timer);
  }, [phase, stop]);

  // Never leave the microphone open when the screen goes away.
  useEffect(() => {
    return () => {
      void recorder.stop().catch(() => undefined);
      void setAudioModeAsync({ allowsRecording: false }).catch(() => undefined);
    };
  }, [recorder]);

  const seconds = Math.min(MAX_RECORDING_SECONDS, Math.floor(recorderState.durationMillis / 1000));

  return {
    phase,
    isRecording: phase === 'recording',
    isBusy: phase === 'transcribing',
    seconds,
    remainingSeconds: Math.max(0, MAX_RECORDING_SECONDS - seconds),
    toggle,
    /** Used by entry points that open straight into listening (deep link, widget). */
    start,
  };
}
