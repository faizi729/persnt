import { Router, type NextFunction, type Request, type Response } from 'express';
import multer from 'multer';

import { env, maxAudioBytes } from '../env';
import { AppError } from '../http/errors';
import { logger } from '../logger';
import { transcribeAudio } from '../sarvam/stt';

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: maxAudioBytes, files: 1 },
});

/**
 * Multer reports its own error type; translate it into the app-facing contract
 * so the client always receives the same `{ error: { code, message } }` body.
 */
function uploadAudio(req: Request, res: Response, next: NextFunction) {
  upload.any()(req, res, (error: unknown) => {
    if (!error) {
      next();
      return;
    }
    if (error instanceof multer.MulterError) {
      if (error.code === 'LIMIT_FILE_SIZE') {
        next(AppError.payloadTooLarge(`Keep recordings under ${env.MAX_AUDIO_MB} MB.`));
        return;
      }
      next(AppError.badRequest('upload_failed', `Audio upload rejected: ${error.code}`));
      return;
    }
    next(error);
  });
}

export const transcribeRouter = Router();

/**
 * POST /v1/transcribe
 * multipart/form-data with a single audio file field. The file is forwarded
 * straight to Sarvam (Saaras) and never written to disk.
 */
transcribeRouter.post('/transcribe', uploadAudio, async (req, res) => {
  // `upload.any()` accepts the file under any field name, so the client is free
  // to call it `audio` or `file`.
  const files = req.files;
  const file = Array.isArray(files) ? files[0] : undefined;

  logger.info('transcribe: audio received', {
    requestId: req.requestId,
    ip: req.ip,
    parts: Array.isArray(files) ? files.length : 0,
    field: file?.fieldname ?? null,
    filename: file?.originalname ?? null,
    mimeType: file?.mimetype ?? null,
    bytes: file?.size ?? 0,
  });

  if (!file) {
    logger.warn('transcribe: rejected, no audio part', { requestId: req.requestId });
    throw AppError.badRequest('audio_missing', 'Send one audio file in the request body.');
  }
  if (file.size < 1024) {
    logger.warn('transcribe: rejected, audio too short', { requestId: req.requestId, bytes: file.size });
    throw AppError.badRequest('audio_too_short', 'That recording was too short. Hold the mic a little longer.');
  }

  const language = typeof req.query.language === 'string' ? req.query.language : undefined;

  const startedAt = Date.now();
  const result = await transcribeAudio({
    data: file.buffer,
    filename: file.originalname || 'recording.m4a',
    mimeType: file.mimetype || 'audio/mp4',
    languageCode: language,
    signal: req.aborted ? AbortSignal.abort() : undefined,
  });

  logger.info('transcribe: done', {
    requestId: req.requestId,
    ms: Date.now() - startedAt,
    bytes: file.size,
    providerRequestId: result.requestId,
    languageCode: result.languageCode,
    transcriptChars: result.transcript.length,
    transcript: result.transcript,
  });

  res.json({
    transcript: result.transcript,
    languageCode: result.languageCode,
    provider: 'sarvam',
    model: env.SARVAM_STT_MODEL,
    mode: env.SARVAM_STT_MODE,
    requestId: result.requestId,
    bytes: file.size,
  });
});

