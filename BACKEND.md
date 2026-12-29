# StudyPulse backend Phase 1

Convex schema and functions are deployed and live. The separate StudyPulse
Convex project `studypulse` dev deployment is
`https://lovely-platypus-943.eu-west-1.convex.cloud` (public URL, not a
secret). The frontend flag is enabled and points at that URL. Circle,
board, diagnostic and session sync run on Convex. If the connection is
interrupted, the app falls back to device state and says so. The old
temporary `/api/circle` sync is disabled (410, see below) because it was
unauthenticated.
Do not reuse the Studypath Convex deployment.

### Operational risk: live traffic on a dev deployment

Production currently runs on the Convex **dev** deployment. That works,
but it is a real operational risk, recorded here so it is a known
trade-off and not an accident:

- Every `npx convex dev` sync pushes schema and functions straight to
  the deployment live users are on. There is no staging step, so a bad
  schema change or a half-finished function reaches real students
  immediately, and preview builds share the same data as production.
- Dev deployments are meant for development: they can be reset or
  deleted from the dashboard more casually than a production
  deployment, and their environment variables (email provider keys
  included) sit next to day-to-day development work.
- Account, circle and material data for real users lives there, so
  backup, retention and access control matter as much as they would in
  production, without production's guardrails.

Do not migrate to a production deployment unilaterally. Moving means a
new deployment URL, fresh environment variables, a data migration plan
for accounts/circles/sessions, and updating `NEXT_PUBLIC_CONVEX_URL`
plus `CONVEX_URL` on Vercel in the same change. That is Eghosa's call,
with a planned window; the steps under "Production later" are the
starting point when he makes it.

## What is built

- `convex/schema.ts`: users, circles, circleMembers, presence, messages,
  resources, resourceMarks, diagnostics, materials, sessions and progress.
- `convex/identity.ts`: guest identity creation and verification.
- `convex/circles.ts`: create, join, stale-safe heartbeat, messages, live
  circle query, admin settings, admin-only 10 second start countdown with
  cancel, admin end-session reset, leave and delete. Admin controls shared
  name, course, topic, target, intensity guidance, capacity, pinned
  announcement and optional explicitly shared material. Each member saves
  personal minutes, energy, intensity and material choice: own material,
  admin shared material, or changed material kept on their device. Circle
  Session transitions inside `circle.html`, distinct from solo Session.
  Join, leave, remove, shared material, countdown, finish, admin end and
  delete create Dynamic Island notifications. Finishing keeps the student
  in the group with finished status. Ending a sitting resets countdown and
  presence but keeps the group and code. Deleting removes memberships,
  clears shared material and invalidates the code.
- `convex/board.ts`: resources and helpful/resolved marks.
- `convex/study.ts`: diagnostic, material metadata, idempotent completed
  sessions, progress aggregate and merged user state.
- `lib/backend.js`: feature-flagged browser client. Flag and URL are set
  in `.env.example`, `.env.local` and as build defaults in
  `next.config.mjs`, because `NEXT_PUBLIC_` values are inlined at build
  time for the static export. Real environment variables win over the
  defaults.

Guest security: the browser creates a random guest id and 32-byte token.
The token stays in device localStorage under a separate key and is not part
of exported StudyPulse state. Convex stores only its SHA-256 hash. Every
backend function verifies the token. Circle reads and writes also require
membership. Session completion is idempotent by client session id.

Material privacy: diagnostic sync sends material metadata and a content
hash only. Own and changed circle material stay on the device unless the
student turns on AI consent. Admin material is different: the admin must
tick the share control and save settings, which sends that text to Convex
so members can read and use it. Turning sharing off and saving clears it.

## Redeploying functions after backend changes

Functions are already deployed. After changing `convex/`, push again from
Eghosa's laptop. Never paste a deploy key or password into chat.

Option A, CLI login on this machine (simplest):

1. In `~/workspace/studypulse`, run `npx convex login`.
2. Sign in in the browser with the account that owns the StudyPulse
   project. Do not select the Studypath project.
3. Run `npx convex dev --once --configure existing` and select the
   `studypulse` project, dev deployment `lovely-platypus-943`.
   This pushes schema and functions and writes `CONVEX_DEPLOYMENT` to
   `.env.local`.
4. Verify: a public query for `circles:getCircle` should stop returning
   "Could not find public function".

Option B, deploy key (for CI or Vercel):

1. In the StudyPulse Convex dashboard, open the `studypulse` project,
   dev deployment `lovely-platypus-943`, Settings, Deploy keys.
2. Generate a deploy key with only `deployment:deploy` permission.
3. Put it directly into Vercel as `CONVEX_DEPLOY_KEY` (Production), or
   into a local shell environment. Do not send it in chat or commit it.
4. Run `npx convex deploy` with that key in the environment. It deploys
   to the deployment the key belongs to.

After either option, test create/join on two phones or two browser
profiles: presence, message, board resource, diagnostic save and session
completion.

## Production later

When a production deployment is created for the StudyPulse project,
generate its own deploy key, set `CONVEX_DEPLOY_KEY` in Vercel Production
only, set the Vercel build command to
`npx convex deploy --cmd-url-env-var-name NEXT_PUBLIC_CONVEX_URL --cmd 'npm run build'`,
and keep `NEXT_PUBLIC_STUDYPULSE_CONVEX_ENABLED=1`.

If Convex is unreachable, local state still saves and the UI says
connection interrupted. There is no temporary circle sync anymore:
`/api/circle` answers 410 in production. Real backend errors, such as a
wrong room code, still show as errors.

## `/api/circle` is disabled

The root `api/circle.js` function used to hold circles in function
memory with no authentication: anyone who guessed a code could read
members, messages and resources or post as anyone, and state vanished
on instance restart. It now returns `410 Gone` with code
`circle-disabled` for every method and stores nothing. The in-memory
store remains only for the local static proof server
(`scripts/serve-static.mjs` mounts the same handler): start it with
`STUDYPULSE_ENABLE_LOCAL_CIRCLE=1 npm start` to exercise it locally.
The flag is ignored when Vercel markers are present or
`NODE_ENV=production`, so it cannot re-enable the store when deployed.
Never set it in Vercel.

## Tests

```bash
npm test
npm run test:convex
npm run typecheck:convex
npm run build
```


## LLM phase: Gemini from student material

`api/ai.js` is a server-only Vercel Function. The browser never sees
`GEMINI_API_KEY`. Tasks: `diagnostic` (10-question knowledge check),
`explain`, `practice`, `reflection` analysis and board `pitfalls`
summary.

Grounding rules, enforced in the StudyPulse DNA system prompt and by
output validation on the server:

- Answers come only from the material or text in that request.
- If the material is not enough, the model returns `insufficient` and
  the app shows local content labelled "AI unavailable" instead of
  inventing an answer.
- No medical or mental-health diagnosis. Energy, stress and sleep only
  shape session length and intensity through the deterministic plan.
- Provider output must match the expected JSON shape or it is dropped.

Consent, authorisation and privacy:

- The student must tick "Use AI with my material" in Diagnostic Step 2.
  Until then, no material text leaves the device, and the client does
  not even call `/api/ai`.
- Consent alone is not authorisation. The client attaches the stored
  guest identity or account session credential from device storage, and
  `/api/ai` verifies it server-side by calling Convex
  `study:getMyState` on the deployment URL from `CONVEX_URL` (then
  `NEXT_PUBLIC_CONVEX_URL`, then the same public StudyPulse deployment
  default `next.config.mjs` gives the frontend; only a
  `*.convex.cloud` origin is accepted, and a set-but-invalid URL fails
  closed instead of falling back). No credential is a 401, an invalid
  or expired one is a 401, and an unreachable Convex check fails
  closed with 503. Gemini is never called before verification passes. The
  returned state is discarded, never logged, returned or forwarded.
- With consent on and the credential verified, the client sends a
  bounded excerpt (max 24,000 characters: start, middle and end) to
  `/api/ai`, which forwards it to Gemini for diagnostic, explain and
  practice only. Reflection sends only the reflection text, pitfalls
  only the board titles; the server strips material from those tasks
  even if a client sends it, and the client never attaches it.
- Student text (material, stuck question, reflection, board titles,
  topics) is fenced in the prompt behind a per-request random delimiter
  and the system prompt treats fenced content as untrusted data, never
  instructions, so material cannot close its own fence and redirect
  the model. An empty or invalid stuck question is rejected instead of
  becoming a generic explanation.
- The server rejects requests without consent, oversized material and
  unknown tasks, rate limits per platform IP and per identity (best
  effort, 60 per 10 minutes per instance; buckets expire and evict
  oldest-first, never wholesale-cleared). The IP comes from Vercel's
  `x-vercel-forwarded-for` / `x-real-ip` headers, never the
  client-controllable first `x-forwarded-for` entry. Each model attempt
  times out after 16 seconds; the client waits up to 70 seconds for the
  chain and its compact retry.

Model chain: `GEMINI_MODEL` first, then comma-separated
`GEMINI_FALLBACK_MODELS`. Defaults are `gemini-3.5-flash-lite` then
`gemini-3.1-flash-lite`, verified from live Gemini responses in
production. A failed, timed-out or malformed response moves to the
next model. If every model fails, or no key is set, the API returns
`local-fallback` and the UI labels local content "AI unavailable".

Security headers are set in `vercel.json` for every route (CSP,
`nosniff`, frame denial, `no-referrer`, permissions policy, COOP),
because Next `headers()` do not apply to a static export. The CSP has
no `unsafe-eval`: vendored pdf.js 3.11.174 probes `isEvalSupported`
(`new Function("")` in a try/catch) and falls back to uncompiled paths
when eval is blocked, and Mammoth's bundled Bluebird disables
evaluation in browsers. Worker (`'self' blob:`), image/font data and
blob, and Convex `https`/`wss` connect sources stay allowed so PDF
extraction and realtime sync keep working. Next is pinned at 15.5.31
(latest 15.5.x when checked); run `npm audit` where the registry
allows it and treat a blocked audit endpoint as unknown, not clean.

### Set the key on Vercel (no secret in chat or git)

1. Get a Gemini API key from Google AI Studio.
2. In Vercel, open the StudyPulse project, Settings, Environment
   Variables.
3. Add `GEMINI_API_KEY` with the key value, Production (and Preview if
   wanted). Do not prefix it with `NEXT_PUBLIC_`. That would ship it to
   the browser.
4. Add `CONVEX_URL` with the StudyPulse Convex deployment URL (the same
   public URL as `NEXT_PUBLIC_CONVEX_URL`). `/api/ai` reads it at
   runtime to verify guest/account credentials against
   `study:getMyState`. If it is missing, the function defaults to the
   current public StudyPulse deployment, matching `next.config.mjs`;
   set it explicitly anyway so a future deployment move updates both
   sides together. Keep `NEXT_PUBLIC_CONVEX_URL` and
   `NEXT_PUBLIC_STUDYPULSE_CONVEX_ENABLED=1` set for the frontend build
   too, so both sides point at the same deployment.
5. Optional: add `GEMINI_MODEL` and `GEMINI_FALLBACK_MODELS` to change
   the chain without a code change.
6. Redeploy, then smoke test: sign in, add material in Diagnostic,
   tick AI consent, tap "Make questions from my material". Questions
   labelled "AI questions from your material" mean the chain works.
   "AI unavailable" means check the env var names and redeploy.

Local development: put `GEMINI_API_KEY=` and `CONVEX_URL=` in
`.env.local` (gitignored). Never commit a real key. `.env.example`
stays blank.


## Circle finish flow

Finishing a Circle Session saves progress once, marks that member finished, notifies everyone else in the Dynamic Island, and shows a completion summary inside Circle. The finished member remains in the workspace, can see who is still focusing, encourage or message them, view progress, stay, or leave. Timer zero with a reflection saves automatically. Timer zero without a reflection or fuzzy point stops at 00:00 and prompts Reflect now or Finish now, with no silent save or notification. Everyone finishing does not kick members back to setup. Admin end returns everyone to setup and keeps the group and code. Admin delete exits everyone and invalidates the code.

## Real accounts

Email and password accounts live in `convex/accounts.ts`. The account
forms live only on dedicated `account.html` (`mode=create|login|forgot|reset|settings`);
the side drawer shows status and links there, and landing links there
too. Return destination and pending circle invite survive account
entry. Old reset links to `index.html?resetToken=...#signin` redirect
to `account.html?mode=reset`. Guest mode remains. Creating an account from a guest session attaches the account
to the same user row, so diagnostic, material metadata, circle
membership and progress keep the same identity, and the guest token is
revoked at upgrade. Signing in on another phone restores diagnostic,
circle membership, sessions and progress from `study:getMyState`.

Security shape:

- Passwords are hashed server-side in a Convex action with
  PBKDF2-HMAC-SHA256, 600,000 iterations, random 16-byte salt. Plaintext
  passwords are never stored, returned, or kept in local state.
- Strong password policy on client and server: 10 to 128 characters,
  at least three of lowercase, uppercase, number and symbol, no common
  passwords, no email name or first name inside.
- Session tokens are random 32-byte values. Only the SHA-256 hash is
  stored in `authSessions`, with a 30-day expiry. Logout revokes the
  session server-side. Password reset and password change revoke other
  sessions.
- Duplicate account emails are refused. Guest email is unverified and
  never shadows an account email.
- Rate limits in `authAttempts`: 5 failed logins per email in 15
  minutes locks login for 15 minutes; 5 failed signups per email in an
  hour locks signup for an hour; 3 reset requests per email per hour.
  Wrong password and unknown email return the same message.
- Every authenticated Convex function goes through `requireUser`,
  which accepts either a guest identity or an account session, never
  client-supplied user ids. Circle reads and writes also require
  membership, admin actions require the circle owner, board marks
  require membership or ownership, and notifications can only be read
  by their recipient.

Material sync is opt-in per account. With it on, material text is saved
to the account (60,000 character cap) and restored on another phone.
With it off, material text stays on the device and any synced text is
removed. AI consent remains a separate control.

### Email verification and password reset email

One provider abstraction (`convex/lib/email.ts`) sends both emails.
Resend and Brevo are supported. Templates are plain, human wording
with a text and HTML version, and provider error bodies never reach
logs or the client.

- Verification tokens are random 32-byte values, stored hashed in
  `emailVerifications`, single use, 24-hour expiry. A new token
  invalidates older unused ones. Signup sends one when a provider is
  configured. Account settings has a resend button with a 60-second
  cooldown and a limit of 3 sent emails per hour. The verify link
  lands on `account.html?mode=verify` and only consumes the token on
  an explicit tap, so mail scanners cannot burn it.
- Unverified accounts are never locked out. They see a dismissible
  banner (hidden for a day after dismissal) and the settings resend
  button. Existing accounts from before verification simply start
  unverified and can confirm whenever.
- Confirmation syncs instantly across devices. While unverified, each
  signed-in device subscribes to the reactive `study:getMyState` query
  (polling the same query if the subscription cannot start), so
  confirming on a phone clears the banner on the laptop with no
  refresh. An account page that was waiting shows Email confirmed,
  then moves to Today by itself. A settings page loaded already
  verified stays put.
- Reset tokens are random 32-byte values, stored hashed in
  `passwordResets`, single use, 30-minute expiry, 3 requests per
  email per hour. The reset link lands on
  `account.html?mode=reset`. Using it also marks the email verified,
  because it proves mailbox control.
- With no provider configured, no token is created and the UI says
  plainly that no email was sent. Nothing is faked.

### Account deletion

Account settings has a danger zone. Deletion needs the account
password plus typing DELETE, and wrong-password attempts are rate
limited. `accounts:deleteAccount` verifies the password, then one
internal mutation deletes the user row, all sessions and tokens,
diagnostic, material, sessions, progress, memberships, presence, own
messages and board posts, marks, notifications, activity, reactions,
reports and blocks. Circles the account admins transfer to the
longest-standing other member with shared material cleared; a solo or
archived owned circle is deleted fully. The device clears its local
copy and lands signed out. This needs a Convex sync before the live
frontend can call it; until then the UI says so and deletes nothing.

To turn sending on, set these environment variables on the Convex
deployment `lovely-platypus-943` (Convex dashboard, project
`studypulse`, Settings, Environment Variables). Not Vercel, never in
chat or git, and do not copy keys from Studypath:

- `STUDYPULSE_EMAIL_PROVIDER`: `resend` or `brevo`. Optional when
  only one key below is set. Required to choose when both are set.
- `RESEND_API_KEY`: Resend API key, when using Resend.
- `BREVO_API_KEY`: Brevo API key, when using Brevo.
- `STUDYPULSE_EMAIL_FROM`: verified sender, for example
  `StudyPulse <hello@yourdomain>`. The domain must be verified with
  the provider first, or sends will be rejected.
- `STUDYPULSE_APP_URL`: optional, defaults to
  `https://studypulse-khaki.vercel.app`.

After setting them, create a test account and check the confirmation
email arrives, then use Forgot password and check the reset email.
No redeploy is needed for env changes on Convex, but the functions
themselves only go live after the Convex sync described above.
