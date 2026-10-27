import { File } from 'expo-file-system';
import * as Localization from 'expo-localization';
import { Platform } from 'react-native';

import { env, devLog } from '@/lib/env';
import type { InterpretResponse, ParseResponse, Task, TaskDraft } from '@/types';

import { apiFetch } from './client';

/** The device's IANA zone, for example `Asia/Kolkata`. */
export function deviceTimeZone(): string {
  try {
    const calendars = Localization.getCalendars();
    const zone = calendars[0]?.timeZone;
    if (typeof zone === 'string' && zone.length > 0) return zone;
  } catch {
    // Fall through to the Indian default; plans ships for India first.
  }
  return 'Asia/Kolkata';
}

function requestContext() {
  return {
    now: new Date().toISOString(),
    timezone: deviceTimeZone(),
  };
}

export type TranscribeResponse = {
  transcript: string;
  languageCode: string | null;
  provider: string;
  model: string;
  requestId: string;
  bytes: number;
};

/**
 * Uploads a recording to the proxy, which forwards it to Sarvam (Saaras).
 * Nothing is transcribed on the device, which keeps the app small and the
 * accuracy high for Hindi and Hinglish.
 */
export async function transcribeRecording(
  uri: string,
  options: { signal?: AbortSignal } = {},
): Promise<TranscribeResponse> {
  const filename = 'plans-recording.m4a';

  if (Platform.OS === 'web') {
    const blob = await (await fetch(uri)).blob();
    devLog('voice: recording ready', { platform: 'web', uri, bytes: blob.size, type: blob.type });

    const form = new FormData();
    form.append('audio', blob, filename);
    const webResult = await apiFetch<TranscribeResponse>('/v1/transcribe', { body: form, signal: options.signal });
    devLog('voice: transcript received', {
      provider: webResult.provider,
      model: webResult.model,
      languageCode: webResult.languageCode,
      uploadedBytes: webResult.bytes,
      providerRequestId: webResult.requestId,
      transcript: webResult.transcript,
    });
    return webResult;
  }

  // Read the file's metadata first: `bytes: 0` or `exists: false` here means the
  // recorder handed us a dead path, which is worth knowing before Sarvam answers.
  const recording = new File(uri);
  devLog('voice: recording ready', {
    uri,
    bytes: recording.size,
    name: recording.name,
    type: recording.type,
    exists: recording.exists,
    willUploadTo: `${env.apiBaseUrl}/v1/transcribe`,
  });

  const result = await apiFetch<TranscribeResponse>('/v1/transcribe', {
    // A factory, not a form: the client may try a second address, and a FormData
    // that was already sent cannot be sent again.
    bodyFactory: () => {
      const form = new FormData();
      // `expo/fetch` is the global fetch since SDK 54, and its multipart writer
      // only accepts a string, a Blob, or an object with `bytes()`. React
      // Native's legacy `{ uri, name, type }` descriptor is none of those and
      // throws "Unsupported FormDataPart implementation" before a single byte
      // leaves the device. expo-file-system's `File` implements Blob, so the
      // native side streams it and knows its filename and mime type.
      form.append('audio', new File(uri));
      return form;
    },
    signal: options.signal,
  });

  devLog('voice: transcript received', {
    provider: result.provider,
    model: result.model,
    languageCode: result.languageCode,
    uploadedBytes: result.bytes,
    providerRequestId: result.requestId,
    transcript: result.transcript,
  });

  return result;
}

export async function parseText(
  text: string,
  options: { source?: 'text' | 'voice'; signal?: AbortSignal } = {},
): Promise<ParseResponse> {
  const source = options.source ?? 'text';
  devLog('parse → sending sentence', { source, chars: text.length, text });

  const result = await apiFetch<ParseResponse>('/v1/parse', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      text,
      source,
      defaultLeadMinutes: env.defaultLeadMinutes,
      ...requestContext(),
    }),
    signal: options.signal,
  });

  devLog('parse ← drafts', {
    providerRequestId: result.requestId,
    upstreamId: result.upstreamId,
    language: result.language,
    drafts: result.tasks.length,
    titles: result.tasks.map((draft) => draft.title),
    note: result.assistantNote,
    usage: result.usage,
  });

  return result;
}

/**
 * Sends only what the model needs about each task — id, title, status and the
 * ordered steps — so the request stays small and the model cannot be confused
 * by fields it has no business touching.
 */
export async function interpretUtterance(
  utterance: string,
  tasks: Task[],
  options: { signal?: AbortSignal } = {},
): Promise<InterpretResponse> {
  devLog('interpret → sending utterance', { chars: utterance.length, tasks: tasks.length, utterance });

  const result = await apiFetch<InterpretResponse>('/v1/interpret', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      utterance,
      tasks: tasks.map((task) => ({
        id: task.id,
        title: task.title,
        status: task.status,
        dueAt: task.dueAt ? new Date(task.dueAt).toISOString() : null,
        category: task.category,
        steps: task.steps.map((step, index) => ({ index, title: step.title, done: step.done })),
      })),
      ...requestContext(),
    }),
    signal: options.signal,
  });

  devLog('interpret ← intent', {
    intent: result.intent,
    taskId: result.taskId,
    confidence: result.confidence,
    candidates: result.candidates.length,
    needsConfirmation: result.needsConfirmation,
    reply: result.reply,
  });

  return result;
}

/** Server-validated drafts still need one last look before they touch the DB. */
export function isUsableDraft(draft: TaskDraft): boolean {
  return typeof draft.title === 'string' && draft.title.trim().length > 0;
}
