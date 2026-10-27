import { env } from '../env';
import { AppError } from '../http/errors';
import { logger } from '../logger';
import { sarvamFetch } from './client';

export type TokenUsage = {
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
};

export type ChatMessage = {
  role: 'system' | 'user' | 'assistant';
  content: string;
};

type SarvamChatResponse = {
  id?: string;
  choices?: Array<{
    index?: number;
    finish_reason?: string | null;
    message?: { role?: string; content?: string | null; reasoning_content?: string | null };
  }>;
  usage?: { prompt_tokens?: number; completion_tokens?: number; total_tokens?: number };
};

/** Pulls the first complete JSON object or array out of a model reply. */
export function extractJson(raw: string): string | null {
  const withoutFences = raw
    .replace(/^\s*```(?:json)?\s*/i, '')
    .replace(/\s*```\s*$/i, '')
    .trim();

  const start = findFirstOpening(withoutFences);
  if (start === -1) return null;

  const open = withoutFences[start]!;
  const close = open === '{' ? '}' : ']';
  let depth = 0;
  let inString = false;
  let escaped = false;

  for (let index = start; index < withoutFences.length; index += 1) {
    const char = withoutFences[index]!;

    if (inString) {
      if (escaped) escaped = false;
      else if (char === '\\') escaped = true;
      else if (char === '"') inString = false;
      continue;
    }

    if (char === '"') inString = true;
    else if (char === open) depth += 1;
    else if (char === close) {
      depth -= 1;
      if (depth === 0) return withoutFences.slice(start, index + 1);
    }
  }

  return null;
}

function findFirstOpening(text: string): number {
  const objectAt = text.indexOf('{');
  const arrayAt = text.indexOf('[');
  if (objectAt === -1) return arrayAt;
  if (arrayAt === -1) return objectAt;
  return Math.min(objectAt, arrayAt);
}

export type ValidationResult<T> = { ok: true; value: T } | { ok: false; issues: string };

export type ChatJsonResult<T> = {
  value: T;
  usage: TokenUsage;
  requestId: string;
};

/**
 * `null` means "thinking disabled" (Sarvam documents `reasoning_effort: None`).
 * Leaving it at `low` made the model spend all of `max_tokens` on reasoning for a
 * long, multi-reminder sentence, so the reply came back empty with
 * `finish_reason: "length"` and the request failed with `ai_output_invalid`.
 */
function reasoningEffort(): 'low' | 'high' | 'max' | null {
  return env.SARVAM_REASONING_EFFORT === 'off' ? null : env.SARVAM_REASONING_EFFORT;
}

/**
 * Asks the model for JSON, then proves it. Sarvam's chat endpoint is
 * OpenAI-compatible, so the request/response shape is the familiar one, but we
 * never *trust* the output: the reply is extracted, validated against a zod
 * schema, and repaired once if it does not match.
 *
 * We deliberately avoid `response_format` here so the parser keeps working if a
 * model variant does not implement structured output.
 */
export async function chatJson<T>(options: {
  system: string;
  user: string;
  validate: (value: unknown) => ValidationResult<T>;
  temperature?: number;
  maxAttempts?: number;
  signal?: AbortSignal | undefined;
}): Promise<ChatJsonResult<T>> {
  const maxAttempts = options.maxAttempts ?? 2;
  const messages: ChatMessage[] = [
    { role: 'system', content: options.system },
    { role: 'user', content: options.user },
  ];

  let lastIssues = 'unknown';
  let usage: TokenUsage = { promptTokens: 0, completionTokens: 0, totalTokens: 0 };
  let requestId = '';

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    const promptChars = messages.reduce((total, message) => total + message.content.length, 0);
    logger.info('sarvam chat → sending prompt', {
      attempt,
      model: env.SARVAM_CHAT_MODEL,
      messages: messages.length,
      promptChars,
      maxTokens: env.SARVAM_CHAT_MAX_TOKENS,
      reasoningEffort: env.SARVAM_REASONING_EFFORT,
    });

    const startedAt = Date.now();
    const response = await sarvamFetch<SarvamChatResponse>({
      path: '/v1/chat/completions',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        model: env.SARVAM_CHAT_MODEL,
        messages,
        temperature: options.temperature ?? 0.1,
        max_tokens: env.SARVAM_CHAT_MAX_TOKENS,
        reasoning_effort: reasoningEffort(),
      }),
      timeoutMs: env.SARVAM_CHAT_TIMEOUT_MS,
      signal: options.signal,
    });

    usage = {
      promptTokens: response.usage?.prompt_tokens ?? 0,
      completionTokens: response.usage?.completion_tokens ?? 0,
      totalTokens: response.usage?.total_tokens ?? 0,
    };
    requestId = response.id ?? requestId;

    const reply = response.choices?.[0]?.message;
    const content = (reply?.content ?? '').trim() || (reply?.reasoning_content ?? '').trim();

    logger.info('sarvam chat ← reply', {
      attempt,
      ms: Date.now() - startedAt,
      providerRequestId: response.id ?? null,
      finishReason: response.choices?.[0]?.finish_reason ?? null,
      replyChars: content.length,
      preview: content.slice(0, 160),
      usage,
    });

    if (!content) {
      logger.warn('sarvam chat reply was empty', { attempt });
      lastIssues = 'the reply was empty';
      messages.push({ role: 'assistant', content: '(empty reply)' });
      messages.push({
        role: 'user',
        content: 'Your previous reply was empty. Reply with ONLY the JSON object, nothing else.',
      });
      continue;
    }

    const json = extractJson(content);
    if (!json) {
      logger.warn('sarvam chat reply had no JSON object', { attempt, preview: content.slice(0, 160) });
      lastIssues = 'no JSON object was found in the reply';
      messages.push({ role: 'assistant', content: content.slice(0, 4000) });
      messages.push({
        role: 'user',
        content:
          'Your previous reply did not contain a JSON object. Reply with ONLY one valid JSON object that matches the schema. No prose, no markdown fences.',
      });
      continue;
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(json);
    } catch (error) {
      lastIssues = `the JSON was malformed (${error instanceof Error ? error.message : 'parse error'})`;
      logger.warn('sarvam chat reply was not valid JSON', { attempt, issues: lastIssues });
      messages.push({ role: 'assistant', content: json.slice(0, 4000) });
      messages.push({
        role: 'user',
        content: `Your previous reply was not valid JSON: ${lastIssues}. Reply again with ONLY corrected JSON.`,
      });
      continue;
    }

    const validation = options.validate(parsed);
    if (validation.ok) {
      return { value: validation.value, usage, requestId };
    }

    lastIssues = validation.issues;
    messages.push({ role: 'assistant', content: json.slice(0, 4000) });
    messages.push({
      role: 'user',
      content: `That JSON is invalid: ${validation.issues}\n\nReply again with ONLY corrected JSON that satisfies every rule.`,
    });

    logger.warn('model output failed validation', { attempt, issues: validation.issues });
  }

  throw AppError.upstream(502, 'ai_output_invalid', 'The AI could not understand that. Please rephrase and try again.', {
    issues: lastIssues,
  });
}
