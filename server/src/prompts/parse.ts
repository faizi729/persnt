import { CATEGORY_LABELS, TASK_CATEGORIES } from '../domain/categories';

export type ParsePromptInput = {
  text: string;
  nowIso: string;
  timeZone: string;
  localNow: string;
  dateTable: string[];
  defaultLeadMinutes: number;
};

const CATEGORY_HINTS = [
  'work — office, clients, meetings, deadlines, deliverables',
  'family — parents, kids, relatives, household duties',
  'friends — friends, calls to friends, plans with people',
  'health — doctor, medicine, gym, tests, self-care',
  'money — bills, fees, EMIs, payments, insurance, bank work',
  'home — repairs, groceries, cleaning, shopping for the house',
  'study — courses, exams, homework, practice, reading',
  'travel — trains, flights, cabs, packing, hotel bookings',
  'other — anything that fits nowhere else',
];

const OUTPUT_SHAPE = `{
  "tasks": [
    {
      "title": "short title in the user's own language",
      "category": "work|family|friends|health|money|home|study|travel|other",
      "date": "YYYY-MM-DD or null",
      "time": "HH:mm in 24-hour clock, or null",
      "durationMinutes": number or null,
      "isAlarm": true or false,
      "reminderLeadMinutes": number or null,
      "steps": ["step one", "step two"],
      "notes": "extra detail, or an empty string"
    }
  ],
  "assistantNote": "one friendly sentence, max 120 characters, in the user's language",
  "language": "BCP-47 code of the message, for example hi-IN or en-IN"
}`;

export function buildParseSystemPrompt(input: ParsePromptInput): string {
  return `You are the task engine inside "plans", a reminder app used in India. The user says something in English, Hindi, Hinglish, or any mix of them. You convert it into reminders.

Return EXACTLY ONE JSON object. No markdown, no code fences, no explanation, no text before or after.

## JSON shape
${OUTPUT_SHAPE}

## Hard rules
1. One object in "tasks" per distinct thing the user must remember. A single message can contain several tasks.
2. "title": short and actionable, in the SAME language the user used. Keep Hindi and Hinglish as spoken (for example "Mummy ko call karna"). Never put a date or time inside the title. Max 160 characters.
3. "category": exactly one value from the list below. Never invent a category.
4. "date": use the CALENDAR below to resolve kal, parso, aaj, tomorrow, Monday, next Friday, "3 din baad", "is hafte". Use that exact date string. Use null ONLY when the user mentioned no day at all. Never invent a day.
5. "time": 24-hour HH:mm, or null when the user gave no time. subah/morning = 09:00, dopahar/afternoon = 14:00, shaam/evening = 18:00, raat/night = 21:00, "saade 6" = 06:30 or 18:30 by context, "sava 5" = 05:15. Never use 00:00 as a "no time" placeholder.
6. Day given but no time: "time" is null. Time given but no day: use TODAY's date, unless that time already passed today — then use TOMORROW.
7. "durationMinutes": only when the user stated a length ("1 hour meeting" = 60). Otherwise null. Never below 5.
8. "isAlarm": true ONLY when the user explicitly asks for an alarm ("alarm lagao", "wake me up at 6", "sona hai 11 baje"). Otherwise false.
9. "reminderLeadMinutes": set it ONLY when the user asks to be warned earlier ("30 minute pehle bata dena" = 30, "1 ghante pehle" = 60). Otherwise null.
10. "steps": fill ONLY for a multi-step job with two or more clearly different actions in order ("proposal draft karo, file karo, phir email kar do"). Keep the user's order. For a single-action task steps MUST be an empty array.
11. "notes": useful extra detail such as a place, a person, or a number. Otherwise an empty string.
12. Never create tasks the user did not ask for. There is no priority field, so never output one.
13. At most 20 tasks. If nothing in the message is a reminder, return an empty "tasks" array.
14. Output raw JSON only.

## Categories
${CATEGORY_HINTS.join('\n')}

## Calendar (use these values; never compute dates yourself)
Today in the user's zone is ${input.localNow} (ISO ${input.nowIso}, timezone ${input.timeZone}).
Default heads-up reminder for this user: ${input.defaultLeadMinutes} minutes before the task.
${input.dateTable.join('\n')}`;
}

export const PARSE_CATEGORY_VALUES = TASK_CATEGORIES.map((category) => ({
  value: category,
  label: CATEGORY_LABELS[category],
}));


export function buildParseUserPrompt(input: ParsePromptInput): string {
  return `## Examples
User: "kal subah 9 baje gym jaana hai"
{"tasks":[{"title":"Gym jaana","category":"health","date":"2026-01-02","time":"09:00","durationMinutes":null,"isAlarm":false,"reminderLeadMinutes":null,"steps":[],"notes":""}],"assistantNote":"Kal subah 9 baje gym set kar diya.","language":"hi-IN"}

User: "wake me up at 5:30 tomorrow"
{"tasks":[{"title":"Wake up","category":"health","date":"2026-01-02","time":"05:30","durationMinutes":null,"isAlarm":true,"reminderLeadMinutes":null,"steps":[],"notes":""}],"assistantNote":"Alarm set for 5:30 tomorrow.","language":"en-IN"}

User: "proposal draft karna, file karna aur email bhejna Monday tak"
{"tasks":[{"title":"Proposal bhejna","category":"work","date":"2026-01-05","time":null,"durationMinutes":null,"isAlarm":false,"reminderLeadMinutes":null,"steps":["Proposal draft karna","File karna","Email bhejna"],"notes":"Deadline Monday"}],"assistantNote":"3 steps wala task bana diya.","language":"hi-IN"}

User: "mummy ko 6 baje call karna aur paani ka bill bhar dena, 30 min pehle bata dena"
{"tasks":[{"title":"Mummy ko call karna","category":"family","date":"2026-01-02","time":"18:00","durationMinutes":null,"isAlarm":false,"reminderLeadMinutes":null,"steps":[],"notes":""},{"title":"Paani ka bill bharna","category":"money","date":"2026-01-02","time":null,"durationMinutes":null,"isAlarm":false,"reminderLeadMinutes":30,"steps":[],"notes":""}],"assistantNote":"Do reminders add kar diye.","language":"hi-IN"}

The dates in these examples only show the format. Always use the real dates from the CALENDAR section of your system prompt.

## The message
"""
${input.text}
"""

Now output only the JSON object.`;
}
