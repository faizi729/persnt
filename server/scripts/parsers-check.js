/* Checks for the trickiest server logic: pulling JSON out of a model reply and
 * coercing it into the validated task shape. Dependency-free on purpose ???
 * `npm run check` builds the project and then runs this file with node. */
process.env.SARVAM_API_KEY ||= 'check-only';

const assert = require('node:assert/strict');
const { extractJson } = require('../dist/sarvam/chat');
const { normaliseParseOutput, ParseOutputSchema, resolveRelativeDate } = require('../dist/domain/task-draft');
const { addDaysToDateString, buildDateTable, isValidDateString } = require('../dist/domain/dates');
const { toTaskCategory } = require('../dist/domain/categories');
const { normaliseInterpretOutput, InterpretOutputSchema } = require('../dist/domain/interpret');

let checks = 0;

// 1. JSON behind a markdown fence
assert.equal(extractJson('```json\n{"a":1}\n```'), '{"a":1}');
checks += 1;

// 2. A brace inside a string must not end the scan early
const tricky = 'Sure!\n{"tasks":[{"title":"Send {draft} \\"v2\\"","category":"work"}],"note":"ok"}\nHope that helps.';
assert.equal(
  extractJson(tricky),
  '{"tasks":[{"title":"Send {draft} \\"v2\\"","category":"work"}],"note":"ok"}',
);
checks += 1;

// 3. Messy-but-recoverable model output becomes a valid ParseOutput
const messy = {
  tasks: [
    { name: 'Mummy ko call karna', label: 'Family', date: '2026-11-03T00:00:00', time: '6:30pm', duration: '45 minutes', alarm: 'no', steps: [{ text: 'Find the number' }, 'Call her'] },
    { title: 'Paani ka bill', category: 'nonsense-category', day: 'tomorrow', at: '', isAlarm: 'yes', remindBefore: '1 hour' },
  ],
  note: 'Do reminders add kar diye.',
  languageCode: 'hi-IN',
};

const normalised = normaliseParseOutput(messy);
const resolved = {
  ...normalised,
  tasks: normalised.tasks.map((task) => ({ ...task, date: resolveRelativeDate(task.date, '2026-11-02', addDaysToDateString) })),
};
const parsed = ParseOutputSchema.safeParse(resolved);
assert.equal(parsed.success, true, JSON.stringify(parsed.error?.issues));
checks += 1;

assert.equal(parsed.data.tasks[0].title, 'Mummy ko call karna');
assert.equal(parsed.data.tasks[0].category, 'family');
assert.equal(parsed.data.tasks[0].date, '2026-11-03');
assert.equal(parsed.data.tasks[0].time, '18:30');
assert.equal(parsed.data.tasks[0].durationMinutes, 45);
assert.deepEqual(parsed.data.tasks[0].steps, ['Find the number', 'Call her']);
assert.equal(parsed.data.tasks[0].isAlarm, false);

assert.equal(parsed.data.tasks[1].category, 'other');
assert.equal(parsed.data.tasks[1].date, '2026-11-03', 'tomorrow resolves relative to today');
assert.equal(parsed.data.tasks[1].time, null);
assert.equal(parsed.data.tasks[1].isAlarm, true);
assert.equal(parsed.data.tasks[1].reminderLeadMinutes, 60);
assert.equal(parsed.data.language, 'hi-IN');
assert.equal(parsed.data.assistantNote, 'Do reminders add kar diye.');
checks += 8;

// 4. A bare array reply still works
const bare = normaliseParseOutput([{ title: 'Gym', time: 'subah' }]);
const bareParsed = ParseOutputSchema.safeParse(bare);
assert.equal(bareParsed.success, true);
assert.equal(bareParsed.data.tasks[0].time, '09:00');
checks += 2;

// 5. Nothing usable fails validation (so the repair retry fires)
assert.equal(ParseOutputSchema.safeParse(normaliseParseOutput({ tasks: [] })).success, false);
assert.equal(ParseOutputSchema.safeParse(normaliseParseOutput('not json')).success, false);
checks += 2;

// 6. Category folding
assert.equal(toTaskCategory('Fitness'), 'health');
assert.equal(toTaskCategory('Misc'), 'other');
assert.equal(toTaskCategory(undefined), 'other');
checks += 3;

// 7. The interpret side
const interpret = InterpretOutputSchema.safeParse(
  normaliseInterpretOutput({ intent: 'DONE', stepIndexes: '0', confidence: '90%', reply: 'ok', taskId: 'abc' }),
);
assert.equal(interpret.success, true);
assert.equal(interpret.data.intent, 'complete_task');
assert.deepEqual(interpret.data.stepIndexes, [0]);
assert.equal(interpret.data.confidence, 0.9, '90% folds to 0.9');
checks += 4;

const ambiguous = InterpretOutputSchema.safeParse(
  normaliseInterpretOutput({ action: 'ambiguous', candidates: [{ id: 't1', reason: 'same word' }] }),
);
assert.equal(ambiguous.success, true);
assert.equal(ambiguous.data.intent, 'unclear');
assert.equal(ambiguous.data.candidates[0].taskId, 't1');
checks += 3;

// 8. Dates
assert.equal(isValidDateString('2026-02-29'), false, '2026 is not a leap year');
assert.equal(isValidDateString('2028-02-29'), true);
assert.equal(addDaysToDateString('2026-12-31', 1), '2027-01-01');
assert.equal(buildDateTable('Asia/Kolkata', new Date('2026-11-02T06:30:00Z')).length, 10);
checks += 4;

console.log(`all ${checks} assertions passed`);
