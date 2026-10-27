import { env } from '../env';
import { AppError } from '../http/errors';
import { logger } from '../logger';
import { sarvamFetch } from './client';

export type SttResult = {
  transcript: string;
  languageCode: string | null;
  requestId: string;
};

type SarvamSttResponse = {
  request_id?: string;
  transcript?: string;
  language_code?: string | null;
};

/**
 * Synchronous speech-to-text (Saaras). Sarvam's REST endpoint accepts up to 30
 * seconds of audio, which is exactly how long the app records.
 *
 * Docs: https://docs.sarvam.ai/api/api-guides-tutorials/speech-to-text/rest-api
 */
export async function transcribeAudio(input: {
  data: Buffer;
  filename: string;
  mimeType: string;
  languageCode?: string | undefined;
  signal?: AbortSignal | undefined;
}): Promise<SttResult> {
  const mimeType = normaliseMimeType(input.mimeType, input.filename);
  const bytes = new Uint8Array(input.data);

  const form = new FormData();
  form.append('file', new Blob([bytes], { type: mimeType }), input.filename);
  form.append('model', env.SARVAM_STT_MODEL);
  form.append('mode', env.SARVAM_STT_MODE);
  if (input.languageCode) form.append('language_code', input.languageCode);

  const startedAt = Date.now();

  logger.info('sarvam stt → sending audio', {
    endpoint: `${env.SARVAM_BASE_URL.replace(/\/+$/, '')}/speech-to-text`,
    model: env.SARVAM_STT_MODEL,
    mode: env.SARVAM_STT_MODE,
    filename: input.filename,
    mimeType,
    bytes: bytes.byteLength,
    languageCode: input.languageCode ?? null,
  });

  const response = await sarvamFetch<SarvamSttResponse>({
    path: '/speech-to-text',
    body: form,
    timeoutMs: env.SARVAM_STT_TIMEOUT_MS,
    signal: input.signal,
  });

  const transcript = typeof response.transcript === 'string' ? response.transcript.trim() : '';

  logger.info('sarvam stt ← response', {
    ms: Date.now() - startedAt,
    providerRequestId: response.request_id ?? null,
    languageCode: response.language_code ?? null,
    transcriptChars: transcript.length,
    transcript,
  });
  logger.debug('sarvam stt ← raw body', { body: response });

  if (!transcript) {
    logger.warn('sarvam stt heard nothing in the audio', {
      ms: Date.now() - startedAt,
      bytes: bytes.byteLength,
      mimeType,
      providerRequestId: response.request_id ?? null,
    });
    throw AppError.badRequest('transcript_empty', 'We could not hear anything in that recording. Please try again.');
  }

  return {
    transcript,
    languageCode: response.language_code ?? null,
    requestId: response.request_id ?? '',
  };
}

/**
 * Sarvam sniffs most codecs but only when the MIME type is one it recognises.
 * React Native sends generic types such as `application/octet-stream`, so we map
 * the recorded file extension onto a supported type first.
 */
function normaliseMimeType(mimeType: string, filename: string): string {
  const supported = new Set([
    'audio/mpeg',
    'audio/mp3',
    'audio/wav',
    'audio/x-wav',
    'audio/wave',
    'audio/aac',
    'audio/x-aac',
    'audio/aiff',
    'audio/x-aiff',
    'audio/ogg',
    'audio/opus',
    'audio/flac',
    'audio/x-flac',
    'audio/mp4',
    'audio/x-m4a',
    'audio/m4a',
    'audio/amr',
    'audio/webm',
  ]);

  const cleaned = mimeType.split(';')[0]!.trim().toLowerCase();
  const extension = filename.slice(filename.lastIndexOf('.')).toLowerCase();

  // Android's mime table reports a recorded `.m4a` as `audio/mpeg`, which is
  // also a supported type — so trusting the mime would send AAC audio to Sarvam
  // labelled as MP3. The extension is the better witness for these containers.
  if (extension === '.m4a' || extension === '.mp4') return 'audio/mp4';

  if (supported.has(cleaned)) return cleaned;

  switch (extension) {
    case '.mp3':
      return 'audio/mpeg';
    case '.wav':
      return 'audio/wav';
    case '.aac':
      return 'audio/aac';
    case '.ogg':
    case '.opus':
      return 'audio/ogg';
    case '.flac':
      return 'audio/flac';
    case '.amr':
      return 'audio/amr';
    case '.webm':
      return 'audio/webm';
    case '.m4a':
    case '.mp4':
    default:
      return 'audio/mp4';
  }
}
