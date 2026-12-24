# StudyPulse backend Phase 1

Convex schema and functions are ready locally. The separate StudyPulse
Convex project `studypulse` exists, dev deployment:
`https://lovely-platypus-943.eu-west-1.convex.cloud` (public URL, not a
secret). The frontend flag is enabled and points at that URL. Functions
are not pushed yet: a public query returns "Could not find public
function", so the app honestly falls back to device state and temporary
`/api/circle` sync until the deploy step below is done.
Do not reuse the Studypath Convex deployment.

## What is built

- `convex/schema.ts`: users, circles, circleMembers, presence, messages,
  resources, resourceMarks, diagnostics, materials, sessions and progress.
- `convex/identity.ts`: guest identity creation and verification.
- `convex/circles.ts`: create, join, heartbeat, messages and live circle query.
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

Material privacy in Phase 1: diagnostic sync sends material metadata and a
content hash only. Material text stays on the device until a later explicit
upload or LLM step is approved.

## Remaining step: deploy the functions (secure)

This machine has no Convex CLI login and no deploy key, so the push needs
Eghosa. Never paste a deploy key or password into chat.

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
completion. The temporary-sync message should no longer appear.

## Production later

When a production deployment is created for the StudyPulse project,
generate its own deploy key, set `CONVEX_DEPLOY_KEY` in Vercel Production
only, set the Vercel build command to
`npx convex deploy --cmd-url-env-var-name NEXT_PUBLIC_CONVEX_URL --cmd 'npm run build'`,
and keep `NEXT_PUBLIC_STUDYPULSE_CONVEX_ENABLED=1`.

If Convex is enabled but unreachable or functions are missing, local state
still saves, circles use temporary sync, and the UI says so. Real backend
errors, such as a wrong room code, still show as errors.

## Tests

```bash
npm test
npm run test:convex
npm run typecheck:convex
npm run build
```
