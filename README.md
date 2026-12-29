# StudyPulse

Study alone is easy to quit. Finish in a circle.

StudyPulse helps students plan a session that fits the day they are having, then study with a small circle that keeps them going. It looks at the topic, energy, sleep, stress and time available. It does not just throw more content at the student.

Built for Cosmo Hacks, College+ division. Solo entry by Eghosa.

## How it works

1. **Diagnostic / Upload materials.** This is important, but it does not block the other pages. After sign-in, open it from the side drawer. Upload notes or past questions, add your course and topic, make a 10-question knowledge check from your material, submit it for a report with weak topics and a recommended intensity you can override, and say how your energy and time look today. StudyPulse uses that to adapt the plan and show the best next step. With AI consent on, Gemini makes the knowledge check from that same material.
2. **Plan.** Simple rules set the session length and intensity. Low energy means a shorter session. High stress means a gentler one, with time to rest.
3. **Circle.** Create a room code or join with one. Admin sets shared course, topic and target. Each member sets personal time, energy, intensity and material choice, then admin starts a 10 second countdown. Circle Session transitions inside `circle.html` with Read, Stuck, Practice, Reflect, presence, encourage, nudge, messages, check-ins and activity.
4. **Session.** Solo sitting on its own page. Read, practise, then write down what still feels fuzzy.
5. **Board.** Share past questions, notes and common mistakes. Say where you are stuck.
6. **Progress.** Finished sessions build your streak and show your energy and stress over time.

## Tech

- Next.js 15.5.31 App Router with static export (`output: 'export'` in `next.config.mjs`), React 19.1.0, Convex client `^1.52.0`. Security headers (CSP, `nosniff`, frame denial, `no-referrer`, permissions policy) are set for every route in `vercel.json`, because Next `headers()` are ignored for a static export.
- PDF/DOCX reading is vendored in `public/vendor/` and loaded lazily in the browser: pdf.js 3.11.174 (`pdf.min.js` plus `pdf.worker.min.js`, version string verified in both bundles) and a bundled Mammoth browser build. The CSP deliberately has no `unsafe-eval`: pdf.js probes `isEvalSupported` with `new Function("")` inside a try/catch and falls back to uncompiled glyph/PostScript paths when eval is blocked, and Mammoth's bundled Bluebird disables evaluation in browsers. `worker-src 'self' blob:`, `img-src`/`font-src` data and blob, and Convex `https`/`wss` connect sources are allowed so extraction, embedded fonts and the realtime backend keep working.
- `npm run build` writes actual connected HTML files to `out/`: `index.html`, `account.html`, `diagnostic.html`, `today.html`, `circle.html`, `session.html`, `board.html` and `progress.html`.
- The bottom pill links directly to Today, Circle, Session, Board and Progress. Diagnostic is a secondary side drawer action and links to `/diagnostic.html`. The drawer shows account status and a Sign up / Sign in or Account settings button only; all account forms live on dedicated `/account.html`. Account entry preserves the return page and circle invite, then lands back there or on Today. Unfinished Diagnostic does not block any section.
- `components/StudyPulseApp.js` is only the shared shell: state, header, side drawer, bottom pill and floating button. No section screen code lives there.
- `lib/plan.js` has the plan rules. They are simple and tested.
- No preset course, topic, questions, peers or resources. A new user starts clean.
- `api/ai.js` is a server-only Vercel Function. Consent alone is not enough: the client also sends the stored guest or account credential, and the function verifies it server-side against Convex `study:getMyState` before anything reaches Gemini. Only then, with student consent, does it send a bounded material excerpt to Gemini for diagnostic questions, explanations and practice, grounded only in that material. Reflection analysis sends only the reflection text and board pitfall summaries only the board titles; material is never attached to those tasks. Student text is fenced as untrusted data in the prompt. Without material, consent, a valid credential or a key, diagnostic/explain/practice stay empty and labelled AI unavailable. No preset questions. Default models are `gemini-3.5-flash-lite`, then `gemini-3.1-flash-lite`; both names are verified from live Gemini responses in production, not guessed. See `BACKEND.md` for the Vercel env setup.
- `api/circle.js` is disabled in production and answers `410 Gone`. It used to be an unauthenticated in-memory circle store, which anyone with a guessed code could read or post to. Real circles run on Convex with membership checks. The in-memory store only runs for the local static proof server when started with `STUDYPULSE_ENABLE_LOCAL_CIRCLE=1`, and that flag is ignored on Vercel and in production.
- Convex schema and functions live in `convex/` and are deployed to the separate StudyPulse Convex project. The frontend flag points at its dev deployment. Account settings also has a password-confirmed danger zone that deletes the account and its server data, transferring admin circles to the longest-standing member. See `BACKEND.md`.
- Progress is saved in localStorage. You can export a backup.
- Real email and password accounts are in `convex/accounts.ts`, with create, sign in, forgot/reset, guest upgrade and signed-in settings on `account.html`. Guest mode remains, and upgrading a guest keeps the same diagnostic, material, circle and progress identity. Signing in on another phone restores account state. Material text sync is opt-in per account. Email verification tokens are single use with a 24-hour expiry and unverified accounts are never locked out, they only see a reminder banner and a resend button in account settings. Confirming on any device updates every signed-in device instantly with no refresh, and a waiting account page shows Email confirmed then moves to Today. Password reset tokens are single use with a 30-minute expiry. Both emails send through one Resend or Brevo provider abstraction in `convex/lib/email.ts`; until a provider key is set on the Convex deployment, the UI says honestly that no email was sent. See `BACKEND.md`.

The design uses charcoal, off-white, ash and lime. Lime is an accent, not a full background. The bottom pill keeps the main sections near your thumb.

## File map

One file per page. Open the file, see that page.

| Page | Connected HTML file | Source route | Screen code |
|---|---|---|---|
| Landing | `out/index.html` at `/index.html` | `app/page.js` | `components/sections/LandingPage.js` |
| Account | `out/account.html` at `/account.html` | `app/account/page.js` | `components/sections/AccountPage.js` |
| Diagnostic | `out/diagnostic.html` at `/diagnostic.html` | `app/diagnostic/page.js` | `components/sections/DiagnosticPage.js` |
| Today | `out/today.html` at `/today.html` | `app/today/page.js` | `components/sections/TodayPage.js` |
| Circle | `out/circle.html` at `/circle.html` | `app/circle/page.js` | `components/sections/CirclePage.js` |
| Session | `out/session.html` at `/session.html` | `app/session/page.js` | `components/sections/SessionPage.js` |
| Board | `out/board.html` at `/board.html` | `app/board/page.js` | `components/sections/BoardPage.js` |
| Progress | `out/progress.html` at `/progress.html` | `app/progress/page.js` | `components/sections/ProgressPage.js` |

Shared pieces: `components/StudyPulseApp.js` (shell, state and `.html` navigation), `components/controls.js` (segmented and stepper inputs), `components/MaterialField.js` (notes box), `app/globals.css` (all styling), `lib/` (plan rules, content, state, material reading), `api/circle.js` and `api/ai.js` (standalone Vercel Functions).

Deployment root is the repository root, not `out/`. Vercel builds the Next static export from the root (`npm run build`, framework Next.js) and serves the root `api/` functions at `/api/ai` and `/api/circle` alongside the exported HTML. Publishing only the contents of `out/` would lose both API routes and the `vercel.json` rewrites and security headers. `out/` is build output; do not deploy it on its own.

Environment variables (Vercel project settings, Production and Preview as needed; never commit real values):

| Variable | Where | Purpose |
|---|---|---|
| `GEMINI_API_KEY` | Vercel, server only | Gemini access for `/api/ai`. Never prefix with `NEXT_PUBLIC_`. |
| `CONVEX_URL` | Vercel, server only | Convex deployment URL `/api/ai` verifies credentials against (`study:getMyState`). Same public deployment URL as below; if unset, `/api/ai` defaults to the current public StudyPulse deployment. |
| `NEXT_PUBLIC_CONVEX_URL` | Vercel build | Convex URL inlined into the static frontend. Also accepted by `/api/ai` if `CONVEX_URL` is unset. |
| `NEXT_PUBLIC_STUDYPULSE_CONVEX_ENABLED` | Vercel build | `1` enables the Convex frontend client. |
| `GEMINI_MODEL`, `GEMINI_FALLBACK_MODELS` | Vercel, optional | Override the verified default model chain. |
| `STUDYPULSE_ENABLE_LOCAL_CIRCLE` | Local only, never Vercel | Enables the in-memory circle store for `npm start` proof runs. Ignored on Vercel/in production. |

Email provider variables live on the Convex deployment, not Vercel; see `BACKEND.md`.

## Limits

- Convex is live, on the project's dev deployment (see `BACKEND.md` for the operational risk that carries and why production migration is a deliberate decision, not an automatic step). If the connection is interrupted, circle sync stops and the UI says so; there is no temporary server-memory fallback anymore, because that store was unauthenticated.
- Sleep, stress and energy are self reported. They only change the plan. This is not medical advice.
- AI output is grounded only in material the student provided and consented to send. If the material is not enough, the app says so and stays empty.
- Scanned PDFs are not supported yet. Paste the text instead.

## Run it

```bash
npm install
npm run dev
npm test
npm run build
npm start
```

`npm start` serves the exported HTML files from `out/` and mounts the root API functions locally. `/api/circle` stays disabled there too unless you start it with `STUDYPULSE_ENABLE_LOCAL_CIRCLE=1 npm start` for a local proof run. Local AI needs `GEMINI_API_KEY` and `CONVEX_URL` in the environment (for example `.env.local`, gitignored), and a real guest or account credential from the app, because `/api/ai` verifies it against Convex before calling Gemini. Set the same variables in Vercel for production.

## Photos

The landing page slideshow uses real photos from Pexels. No AI pictures.

- `public/images/study-8199602.jpg`, https://www.pexels.com/photo/8199602/
- `public/images/study-5940844.jpg`, https://www.pexels.com/photo/5940844/
- `public/images/study-6684551.jpg`, https://www.pexels.com/photo/6684551/
- `public/images/study-7777667.jpg`, https://www.pexels.com/photo/7777667/

## AI disclosure

AI tools helped with planning, code and review. Eghosa understands the plan rules, circle model and adaptive difficulty, and can explain them.

## Notes

The app starts empty. There are no sample users, demo peers, preset topics, preset questions or fake progress.

Your own material text stays on your device unless AI consent is on and your stored guest or account credential verifies against Convex. The credential itself is sent only to StudyPulse's own `/api/ai` function, which checks it with Convex and discards the returned state. Diagnostic sync sends metadata and a content hash only. The one exception is admin shared material: admin must explicitly tick share and save, then members can use that text. Turning sharing off and saving clears the shared copy.


## Circle finish flow

Finishing a Circle Session saves progress once, marks that member finished, notifies everyone else in the Dynamic Island, and shows a completion summary inside Circle. The finished member remains in the workspace, can see who is still focusing, encourage or message them, view progress, stay, or leave. Timer zero with a reflection saves automatically. Timer zero without a reflection or fuzzy point stops at 00:00 and prompts Reflect now or Finish now, with no silent save or notification. Everyone finishing does not kick members back to setup. Admin end returns everyone to setup and keeps the group and code. Admin delete exits everyone and invalidates the code.
