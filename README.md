# Plans

**A voice-first personal assistant that helps you manage your life and follow through on what matters.**

Plans is not another task list. You say what you need to do — in Hindi, English or Hinglish — and Plans
works out the details, keeps the responsibility organised, reminds you at the right time, and helps you
finish it. Say *"I'm visiting my parents tomorrow, remind me to buy their medicines, call before leaving
and take the documents"* and you get three organised responsibilities, not three forms to fill in.

Built for India: reminders that work with no internet, real Clock alarms on Android, calendar sync,
multi-step tasks you can tick off by talking, and one calm question instead of a stream of alerts.

```
app (Expo / React Native)  ──►  Plans proxy server  ──►  api.sarvam.ai
   SQLite on the device            holds the API key        Saaras STT + Sarvam-105B
```

---

## Design principles

These decide every feature in this repo. When a new idea conflicts with one of them, the principle wins.

| Principle | What it means here |
| --- | --- |
| **Autonomy** | The user stays in control. Plans asks, offers choices, and never scolds. "Not yet" reschedules; it does not mark a failure. |
| **Cognitive load** | One input for everything. No priority pickers, no categories to choose, no per-task settings. The AI decides; the user confirms. |
| **Follow-through** | Reminding is the start, not the product. Multi-step tasks, progress you can speak, and a check-in that actually helps. |
| **Emotional design** | Supportive, never guilt-inducing. The check-in asks "How did it go?", not "Why haven't you done this?" |
| **Trust** | A reminder that silently fails is worse than no reminder. Local scheduling, exact alarms, a loud error when something is wrong. |
| **Meaningful choice** | Three reminder styles and a quiet window — enough to fit your life, not enough to make the app a configuration project. |

## What is in the box

| Requirement | Where it lives |
| --- | --- |
| Add tasks by speaking or typing, one input for everything | `src/app/capture.tsx`, `src/components/voice-input.tsx` |
| One sentence becomes several tasks | server `POST /v1/parse` → `src/services/tasks.ts` |
| Hindi / Hinglish understanding, titles kept in the user's language | `server/src/prompts/parse.ts` |
| One heads-up before, one at the time | `src/services/reminders/scheduler.ts` |
| Reminders fire locally, no internet needed | `expo-notifications` scheduled triggers only |
| Real alarms through the Android Clock app | `src/services/alarms.ts` |
| Events added to the phone calendar | `src/services/calendar.ts` |
| No priorities, no per-task settings, nothing cluttered | one `status` field with four values, in `src/types/index.ts` |
| Bundled alerts when tasks land together | `clusterTasks()` in the scheduler |
| One morning digest | `scheduleDigest()` in the scheduler |
| Single-step and multi-step tasks in the same model | `task_steps` table; a single-step task simply has no rows |
| Milestone tracking by speaking | server `POST /v1/interpret` → `src/services/ai-actions.ts` |
| One-tap confirm when a sentence could match two tasks | `needsConfirmation` + `src/components/say-whats-done.tsx` |
| Task closes and its alerts are cancelled when the last step is done | `completeTask()` |
| Check-in 15 minutes after the time, asked once | `answerCheckIn()` + `src/components/check-in-card.tsx` |
| Gentle / Direct / Minimal reminder styles | `reminderStyle` in `src/db/settings.repo.ts`, applied by the scheduler |
| Quiet hours that defer incidental alerts only | `shiftOutOfQuietHours()` |
| Check-ins on your terms: ask, manual, or summary only | `followUp` setting |
| Ignored check-in waits in "Needs update" without repeating | `src/services/reconciler.ts` |
| Free plan 5 AI entries a day, Pro about 20 | `src/services/entitlements.ts` |
| Sarvam key never on the device | `server/` |

## Quick start

```bash
# 1. the app
npm install
cp .env.example .env            # Windows: copy .env.example .env
npx expo start

# 2. the proxy server (a second terminal)
npm run server:install
cp server/.env.example server/.env
#   put your key from https://dashboard.sarvam.ai into server/.env
npm run server:dev              # http://localhost:8787
```

Point nothing anywhere: leave `EXPO_PUBLIC_API_BASE_URL` **empty**. The proxy runs
on the machine running Metro, so the app reuses the host its JS bundle came from
(`Constants.expoConfig.hostUri`), and an Android emulator swaps that for
`10.0.2.2` — the address an emulator maps onto the host's loopback.

| Where the app runs | Address it uses | Extra step |
| --- | --- | --- |
| Android emulator | `http://10.0.2.2:8787` | none |
| iOS simulator, web, desktop browser | the dev server's host | none |
| Physical phone over Wi-Fi | the dev server's LAN address | set `HOST=0.0.0.0` in `server/.env` |

Thanks to `10.0.2.2` the app never needs your Wi-Fi address, a firewall rule or an
`adb reverse` tunnel. A physical phone needs both devices on the same network and
a proxy that accepts LAN connections.

Do **not** use `adb reverse` for port 8787. It can accept connections while
answering nothing, which looks exactly like a server that is down — that failure
mode has cost real debugging hours. (`npx expo start` may still tunnel Metro's own
port; that is separate, automatic, and not the proxy.)

The proxy binds `HOST=127.0.0.1` rather than `localhost` on purpose: on Windows
`localhost` resolves to `::1`, which is IPv6-only. Binding `127.0.0.1` answers on
**both** `http://localhost:8787` and `http://127.0.0.1:8787`.

Editing `.env` needs a restart with a cleared cache: `npx expo start --clear`.

On first launch the app asks for an email and a password (8+ characters) and creates the
account on your proxy — `server/data/users.json`, scrypt-hashed. That is one screen, once:
the token is kept in the device keychain and does not expire. Everything about tasks stays on
the phone either way.

### You need a development build

`expo-notifications` (on Android), `expo-calendar`, `expo-audio` and
`expo-intent-launcher` are **not** in Expo Go. Build once and install it:

```bash
npx expo run:android            # or: npx expo run:ios
# or, in the cloud
npx eas-cli@latest build --profile development --platform android
```

If you launch in Expo Go anyway, plans does **not** crash: `expo-notifications`
is loaded through `src/services/reminders/notifications.ts`, which requires it
lazily and catches the failure. The app boots, tasks and steps work, and the
timeline, Settings and onboarding all say that reminders need a development
build — instead of leaving you wondering why nothing ever fires.

> The same trick is not needed for `expo-calendar`: it detects Expo Go itself and
> swaps in a stub that only throws when a calendar method is called, and every
> calendar call in the app is wrapped in a try/catch.

## Commands

```bash
npm start                # dev server
npm run android          # dev server + Android
npm run ios              # dev server + iOS
npm run web              # dev server + web
npm run typecheck        # tsc --noEmit
npm run lint             # eslint via expo lint
npm run doctor           # expo-doctor: dependency + config check

npm run server:dev       # proxy server with reload, on http://localhost:8787
npm run server:build     # compile the server to server/dist
npm run server:start     # run the compiled server
npm run server:typecheck # typecheck the server
npm run server:check     # build, then assert the JSON parser and coercions
```

## How it works

### One data model

There is a single `tasks` table and a single task shape. A task with steps has rows in
`task_steps`; a task without steps has none. Nothing downstream has to know which kind it is,
which is exactly why "single or multi-step" is never a question the user is asked.

The four statuses are `scheduled`, `done`, `needs_update` and `cancelled`. There are no
priority levels and no per-task settings — every task gets the same heads-up, the same
alert, and the same single check-in.

### The reminder engine

`rebuildSchedule()` in `src/services/reminders/scheduler.ts` cancels the whole queue and
draws it again from the database on every change. The queue is small, so the cost is
irrelevant, and there is exactly one code path to reason about:

1. **Heads-up** — `due − 30 min` (per task, when the user asked for something else). Skipped entirely in
   the Minimal style.
2. **It is time** — at `due`, using `delivery: 'alarmClock'` for tasks created by asking for
   an alarm, so Android treats them as real alarms and fires them through Doze.
3. **Bundling** — tasks landing within 15 minutes of each other collapse into one
   "3 things at 6:00 pm" alert. Real alarms are never bundled.
4. **Anytime tasks** — a task with no time of day gets one evening nudge, never a fake 9 am
   deadline.
5. **Check-in** — `due + 15 min`: "How did it go?" with Done / Not yet attached to the
   notification itself. Not offered in the Minimal style or when check-ins are set to manual/summary.
6. **Morning digest** — one notification at 8 am listing the day, rescheduled on every open so
   its contents always match reality.

### Customisation with boundaries

Three settings, and deliberately no more. None of them changes what a task *is* — tasks stay equal —
they only change how much Plans says and when it is allowed to say it.

| Setting | Values | Effect |
| --- | --- | --- |
| **Reminder style** | Gentle · Direct · Minimal | Wording, and whether a heads-up and check-in exist at all |
| **Check-ins** | Ask me · Manual · Summary | Whether Plans asks how it went, or stays silent and waits in Updates |
| **Quiet hours** | Off, or a window (e.g. 10 pm → 7 am) | Defers heads-ups, check-ins and the digest to the end of the window |

Quiet hours never silence **the alert at the time the user chose**. Dropping a reminder someone
explicitly asked for would break the one thing a reminder app has to get right; a heads-up or a
check-in arriving at 11 pm is merely unhelpful, so those wait.

### The check-in, in the user's words

```
How did it go?
[ ✓ I finished it ]  [ Move to later ]
   It didn't happen — leave it for now
```

Choosing "Move to later" offers *in an hour / tonight / tomorrow* instead of a bare "snooze".
"It didn't happen" moves the task to **Needs update** and stops all further alerts — no repeat
notifications, no streak to break, no guilt. From a notification, the same two answers are one tap.

### Quick access

Everything is reachable through the `plans://` deep link, so a widget, shortcut or assistant
integration is a thin shell over an existing route:

| Link | Opens |
| --- | --- |
| `plans://capture` | the voice + text capture sheet |
| `plans://capture?prefill=…` | capture, pre-filled and editable |
| `plans://` | the timeline |

Platform work for the shells themselves is deliberately not faked in this repo: Android app
shortcuts / Quick Settings tiles and iOS App Intents + widgets each need their own native module
and a development build, and they must be validated on a device before they ship. The routing and
`prefill` contract above are already in place so that work is additive.

### Nothing nags twice

`src/services/reconciler.ts` runs at boot, whenever the app returns to the foreground, and on
a slow timer while it is open. A check-in that is ignored for an hour moves its task into
**Needs update**, where it stops alerting entirely and waits for a human answer. That is the
whole reason plans needs no background task, no push server, and no repeat-alert loop.

### Talking about what is done

`POST /v1/interpret` receives the user's sentence and their real task list, and answers with
one intent: which task, which steps, a new date, or `unclear`. The server strips any task id
it did not send, and below 0.6 confidence the app shows a one-tap confirm instead of guessing.

### The proxy server

The app never holds the Sarvam key. It asks the server to transcribe audio and to read
sentences; the server asks Sarvam and validates the answer before returning it. Model output
is coerced into the exact shape the schema demands, then validated, then repaired once with
the errors attached if it does not pass. See [`server/README.md`](server/README.md).

### Accounts

One email and one password, once. `POST /v1/auth/register` and `POST /v1/auth/login` are the
only endpoints that answer without a token; everything else under `/v1` needs
`Authorization: Bearer <token>` and returns `401` with `code: "invalid_token"` otherwise.

Tokens are long-lived on purpose (`JWT_TTL_DAYS`, ten years by default, `0` for no expiry at
all) because this is a personal reminder app: signing in again is pure friction. The token
lives in the device keychain through `expo-secure-store`, so the app opens straight to the
timeline; a saved session counts as signed in even with no network, and only an actual `401`
from the server clears it.

Nothing about a task is ever sent to the server. Accounts exist to give an AI request a
name, which is also why there is no password reset — losing a password loses an account,
never a reminder.

Account rows live in Postgres — Supabase, table `plans.users` — whenever `DATABASE_URL` is
set in `server/.env`; leave it empty and they go to `server/data/users.json` so a laptop
without a database still runs. The schema is one Prisma model
(`server/prisma/schema.prisma`); `npx prisma db push` creates the table, and the server also
creates it on boot. It sits in a `plans` schema rather than `public` so Supabase's public
REST interface can never read a password hash.

## Project layout

```
src/
  app/                     Expo Router routes — every file here is a screen
    _layout.tsx            providers, notification wiring, splash control
    (tabs)/                Today · Updates · Settings (native tab bar)
    capture.tsx            the voice + text sheet
    task/[id].tsx          one reminder in full
    onboarding.tsx         the three permissions
  components/              presentational components
    ui/                    design system: Surface, Button, Icon, Screen, …
  constants/               theme tokens, category labels and colours
  db/                      SQLite schema, client, repositories
  hooks/                   use-recorder, theme, colour scheme
  lib/                     datetime, ids, env, selectors
  providers/               app-wide state, notification actions, banners
  services/                everything that touches the outside world
    api/                   the proxy client
    reminders/             scheduler, channels, categories, actions
  types/                   the domain model and the server contract

server/                    Express + zod proxy; see its README
```

## Permissions and platform limits

| Permission | Why | If refused |
| --- | --- | --- |
| Notifications | The whole product | Nothing can remind you; the app says so plainly |
| Microphone | Turning speech into tasks | Typing still works |
| Calendar (write) | Mirroring reminders into the calendar | Reminders stay in the app only |
| Exact alarms (Android) | Firing alerts through Doze | Android silently downgrades to best-effort timing |

**iOS has no public API for Clock alarms.** If the user asks for an alarm on iOS they get a
time-sensitive notification instead, and the app says so rather than pretending. On Android
`SET_ALARM` is handed to the Clock app with the time pre-filled; the silent path needs
`com.android.alarm.permission.SET_ALARM`, which normal apps cannot hold, so the first attempt
is expected to be refused and the hand-off is the real path.

## Cost and pricing

The numbers from the product spec live in the server config, so a price change is a config
change and not a release:

```
Free   5 AI entries a day (text and voice count the same)
Pro    ₹59/month or ₹499/year, UPI Autopay, about 20 entries a day
```

`GET /v1/plans` also returns a margin estimate after 18% GST and the roughly 15% Play Store
fee, with the Sarvam cost per user as a visible input. Verify both against the Sarvam
dashboard before launch.

## Notes and known gaps

- **This repo is on Expo SDK 57.** Native tabs are therefore imported from
  `expo-router/unstable-native-tabs`; SDK 58 renames that path to `expo-router/native-tabs`.
  One line in `src/app/(tabs)/_layout.tsx`.
- **Reminders need a development build.** Expo Go on Android has no notifications
  module, so `notificationsSupported` is false, the queue is never scheduled, and
  the UI says so in three places. Everything else — parsing, steps, check-ins,
  calendar, the local database — works in Expo Go.
- **Storage is local.** Tasks live in SQLite on the phone. The server is stateless and never
  stores a task, which is why there is nothing to sync yet.
- **Pro billing is a preview switch.** UPI Autopay is not connected in this build; the switch
  exists so the Pro limits and behaviour can be tested, and is labelled as such in Settings.
- **Date edits are quick-picks** (today, tomorrow, next week, snooze) rather than a full date
  picker, which keeps the detail screen to one screenful.
- **The reminder queue is a snapshot.** A month of notifications is queued at a time and
  rebuilt every time the app opens, so it survives being closed for weeks — but never while
  the phone is off and the app has not run since.

## Learn more

- [Expo Router](https://docs.expo.dev/router/introduction)
- [expo-notifications](https://docs.expo.dev/versions/latest/sdk/notifications)
- [Sarvam speech-to-text](https://docs.sarvam.ai/api/api-guides-tutorials/speech-to-text/rest-api)
- [Sarvam chat completions](https://docs.sarvam.ai/api/api-guides-tutorials/chat-completion/overview)

