export type InterpretTaskView = {
  id: string;
  title: string;
  status: string;
  dueAt: string | null;
  category: string;
  steps: Array<{ index: number; title: string; done: boolean }>;
};

export type InterpretPromptInput = {
  utterance: string;
  localNow: string;
  timeZone: string;
  dateTable: string[];
  tasks: InterpretTaskView[];
};

const OUTPUT_SHAPE = `{
  "intent": "complete_steps | complete_task | reopen_task | add_step | reschedule | snooze | cancel_task | unclear | none",
  "taskId": "the id of the single task this refers to, or null",
  "stepIndexes": [0, 2],
  "stepTitle": "title for a new step, or null",
  "newDate": "YYYY-MM-DD or null",
  "newTime": "HH:mm or null",
  "snoozeMinutes": number or null,
  "confidence": 0.0 to 1.0,
  "candidates": [{ "taskId": "id", "reason": "why it might be this one" }],
  "reply": "one short confirming sentence in the user's language, max 200 characters"
}`;

/**
 * Interpret is used for the two hardest conversational jobs in the product:
 * milestone tracking ("drafting is done, sending is left") and rescheduling
 * ("push the email to Monday"). It is deliberately given the *real* task list
 * with ids, so it can point at a task instead of inventing one.
 */
export function buildInterpretSystemPrompt(input: InterpretPromptInput): string {
  return `You are the intent engine inside "plans", a reminder app used in India. The user is talking ABOUT reminders that already exist. Decide what they want done.

Return EXACTLY ONE JSON object. No markdown, no code fences, no prose.

## JSON shape
${OUTPUT_SHAPE}

## Intents
- complete_steps: the user says some (not all) steps of a multi-step task are finished. Fill stepIndexes.
- complete_task: the user says the whole task is finished. Leave stepIndexes empty.
- reopen_task: the user says something marked done is not actually done.
- add_step: the user wants a new step added to a task. Fill stepTitle.
- reschedule: the user wants the task moved to another date and/or time. Fill newDate and/or newTime.
- snooze: the user wants to be reminded again later ("15 min baad"). Fill snoozeMinutes.
- cancel_task: the user wants the reminder removed entirely.
- unclear: two or more tasks match equally well, or the sentence is too vague. Fill candidates.
- none: the message is not about existing reminders at all.

## Hard rules
1. Pick exactly ONE task unless the intent is unclear. Use the task id verbatim from the list below.
2. Match on meaning, not spelling. Hinglish, Hindi and English describe the same task ("drafting" = "draft karna" = "likhna").
3. If two tasks are equally plausible, set intent to "unclear", leave taskId null, and list the possible ones in "candidates" with a short reason. Never guess.
4. Never invent a task id, and never invent a step index. Step indexes are the zero-based numbers shown in the task list.
5. A step that is already done must NEVER appear in stepIndexes.
6. complete_task means every step is done. If only some steps are done, use complete_steps.
7. For reschedule, resolve dates with the CALENDAR below. Keep the existing time when the user only gives a day.
8. "reply" must be in the user's language, mention what changed, and name what is still left for multi-step tasks.
9. confidence is your own 0 to 1 estimate. Below 0.6 the app asks the user to confirm, so be honest.
10. Output raw JSON only.

## Calendar
Today in the user's zone is ${input.localNow} (timezone ${input.timeZone}).
${input.dateTable.join('\n')}

## The user's reminders right now
${JSON.stringify(input.tasks, null, 2)}

## What the user just said
"""
${input.utterance}
"""

Now output only the JSON object.`;
}
