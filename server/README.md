# plans — proxy server

A deliberately small Express service that keeps the **Sarvam API key off the
device**. The mobile app never talks to Sarvam directly; it talks to this server,
and this server holds the key.

```
app  ──►  plans-server  ──►  api.sarvam.ai
              (key lives here)
```

## Why it exists

1. **No secret on the phone.** Anything shipped in the app bundle can be
   extracted, so an API key in `EXPO_PUBLIC_*` is a leaked key.
2. **One place to change models or prompts.** Prompt tuning ships without an
   app-store review.
3. **A quota shield.** Rate limits and per-IP daily ceilings mean a tampered build
   cannot drain the Sarvam balance.

## Run it

```bash
cd server
cp .env.example .env      # then paste your Sarvam key into SARVAM_API_KEY
npm install
npm run dev               # http://localhost:8787
```

Development with a hot reload uses `tsx watch`; production uses
`npm run build && npm start`.

## Checks

```bash
npm run typecheck   # tsc --noEmit
npm run check       # builds, then asserts the JSON parser and coercions
```

`scripts/parsers-check.js` is dependency-free on purpose. It proves the parts
most likely to break in production: pulling a JSON object out of a model reply
that is wrapped in prose or fences, coercing messy fields (`"6:30pm"`,
`"45 minutes"`, `"yes"`, `"2026-11-03T00:00:00"`), folding unknown categories,
and resolving relative dates.

## Endpoints

| Method | Path                  | Auth   | Body                                   | Returns |
| ------ | --------------------- | ------ | -------------------------------------- | ------- |
| `GET`  | `/health`             | none   | —                                      | liveness + configured models |
| `POST` | `/v1/auth/register`   | none   | `{ email, password }`                  | `{ token, expiresAt, user }` |
| `POST` | `/v1/auth/login`      | none   | `{ email, password }`                  | `{ token, expiresAt, user }` |
| `GET`  | `/v1/auth/me`         | bearer | —                                      | `{ user }` |
| `POST` | `/v1/transcribe`      | bearer | `multipart/form-data`, one audio file  | `{ transcript, languageCode }` |
| `POST` | `/v1/parse`           | bearer | `{ text, now, timezone, defaultLeadMinutes }` | `{ tasks: TaskDraft[], assistantNote }` |
| `POST` | `/v1/interpret`       | bearer | `{ utterance, now, timezone, tasks[] }` | `{ intent, taskId, stepIndexes, … }` |
| `GET`  | `/v1/plans`           | bearer | —                                      | India pricing + margin estimate |

`bearer` means `Authorization: Bearer <token>`; without it the answer is `401` with
`code: "invalid_token"`. Tokens are HS256 JWTs signed with `JWT_SECRET` and last
`JWT_TTL_DAYS` days (`0` = no `exp` claim at all, i.e. never expires).

### Accounts storage

| `DATABASE_URL` | Where accounts live | Use it for |
| --- | --- | --- |
| set (Supabase URI) | Postgres, table `plans.users`, via Prisma | everything real |
| empty | `server/data/users.json` (git-ignored) | a laptop with no database |

Passwords are always scrypt hashes (`scrypt$<salt>$<hash>`), never reversible, and the same
code path serves both backends. `/health` reports which one is live as `"accounts"`.

The table lives in the **`plans` schema**, not `public`, on purpose: Supabase exposes
`public` over PostgREST and the anon key is public, so a table of password hashes must not
be reachable that way. The server also creates the schema on boot
(`src/db/prisma.ts → ensureSchema()`), so a fresh database needs no manual step.

With `DATABASE_URL` set, a database that cannot be reached **stops the boot** with
`cannot use the database in DATABASE_URL`. That is deliberate: silently writing to a local
file while the real database is down would split your accounts in two.

### Prisma

The ORM is Prisma, pinned to **v6**: v7 is ESM-only and this server compiles to CommonJS.
The whole data layer is one model in [`prisma/schema.prisma`](prisma/schema.prisma).

```bash
npx prisma db push       # create/update tables from the schema (what Supabase projects need)
npx prisma studio        # browse the table in a browser
npm run db:generate      # rebuild the client after changing the schema
npx prisma migrate deploy   # only for an empty database — see the note below
```

`migrate deploy` refuses to run on a Supabase project (`P3005: The database schema is not
empty`) because the `public` schema already contains objects such as PostGIS's
`spatial_ref_sys`. Use `db push` there; keep `prisma/migrations/0001_init/migration.sql`
for databases that start empty.

On Windows, stop the server before `prisma generate` — the running process holds
`query_engine-windows.dll.node`, and Prisma then fails with `EPERM: operation not permitted,
rename …`.



### TaskDraft

```json
{
  "title": "Mummy ko call karna",
  "category": "family",
  "date": "2026-10-18",
  "time": "18:00",
  "durationMinutes": null,
  "isAlarm": false,
  "reminderLeadMinutes": 30,
  "steps": ["Draft the proposal", "File it", "Email it"],
  "notes": ""
}
```

`date`/`time` are in the **user's local wall clock**. The app turns them into an
absolute instant using the device's own timezone, which is why the server never
has to do DST arithmetic.

### Errors

Every failure — including Sarvam's — uses one shape:

```json
{ "error": { "code": "ai_busy", "message": "The AI service is busy. Please try again in a moment.", "requestId": "…" } }
```

## Sarvam models used

| Job | Endpoint | Model |
| --- | --- | --- |
| Speech → text | `POST /speech-to-text` | `saaras:v4` (auto language detect, 22 Indic languages + English) |
| Text → tasks / intents | `POST /v1/chat/completions` | `sarvam-105b` (128K context) |

The model is asked for JSON, the reply is extracted with a brace-matching
scanner, then validated with zod against a normalised shape. If validation
fails the model is asked once more with the exact errors attached. Only
`response_format`-free plain JSON is used, so the parser keeps working across
model variants.

## Hardening knobs

| Variable | Purpose |
| --- | --- |
| `APP_SHARED_SECRET` | When set, `/v1/*` requires the `x-plans-key` header |
| `DATABASE_POOL_MAX` | Postgres connections held by this process (Supabase counts them) |
| `DATABASE_TIMEOUT_MS` | Connect + statement + query timeout |
| `RATE_LIMIT_MAX_REQUESTS` | Requests per IP per window |
| `DAILY_AI_CALL_LIMIT_PER_IP` | Absolute daily ceiling per IP |
| `MAX_AUDIO_MB` | Recording size cap (Sarvam's sync REST limit is 30 seconds) |
| `CORS_ORIGINS` | Comma separated allow-list, or `*` |

Both limiters are in-memory, which is enough for one instance. For a
multi-instance deployment, swap the two `Map`s in `src/http/middleware.ts` for
Redis — the call sites do not change.

## Deploy

Any Node 20+ host works. Set `NODE_ENV=production`, `CORS_ORIGINS` to your
origins, and point the app at the public URL through `EXPO_PUBLIC_API_BASE_URL`.

> Storage on the phone is local-only today (SQLite on the device). This service
> is stateless; user accounts and sync arrive later.
