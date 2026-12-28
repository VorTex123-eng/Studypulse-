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

- Next.js App Router with static export (`output: 'export'` in `next.config.mjs`).
- `npm run build` writes actual connected HTML files to `out/`: `index.html`, `account.html`, `diagnostic.html`, `today.html`, `circle.html`, `session.html`, `board.html` and `progress.html`.
- The bottom pill links directly to Today, Circle, Session, Board and Progress. Diagnostic is a secondary side drawer action and links to `/diagnostic.html`. The drawer shows account status and a Sign up / Sign in or Account settings button only; all account forms live on dedicated `/account.html`. Account entry preserves the return page and circle invite, then lands back there or on Today. Unfinished Diagnostic does not block any section.
- `components/StudyPulseApp.js` is only the shared shell: state, header, side drawer, bottom pill and floating button. No section screen code lives there.
- `lib/plan.js` has the plan rules. They are simple and tested.
- No preset course, topic, questions, peers or resources. A new user starts clean.
- `api/ai.js` is a server-only Vercel Function. With student consent it sends a bounded material excerpt to Gemini for diagnostic questions, explanations, practice, reflection analysis and board pitfall summaries, grounded only in that material. Without material, consent or a key, diagnostic/explain/practice stay empty and labelled AI unavailable. No preset questions. See `BACKEND.md` for the Vercel env setup.
- `api/circle.js` is a standalone Vercel Function for circle presence, messages and resources. Static HTML still calls `/api/circle` and `/api/ai`.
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

For deployment, publish the contents of `out/` as the static site and keep `api/circle.js` plus `api/ai.js` at the project root so Vercel serves them at `/api/circle` and `/api/ai`.

## Limits

- Convex is live. If the connection is interrupted, circles fall back to temporary server-memory sync and the UI says so.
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

`npm start` serves the exported HTML files from `out/` and mounts the root API functions locally. Set `GEMINI_API_KEY` in Vercel if you want AI explanations.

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

Your own material text stays on your device unless AI consent is on. Diagnostic sync sends metadata and a content hash only. The one exception is admin shared material: admin must explicitly tick share and save, then members can use that text. Turning sharing off and saving clears the shared copy.


## Circle finish flow

Finishing a Circle Session saves progress once, marks that member finished, notifies everyone else in the Dynamic Island, and shows a completion summary inside Circle. The finished member remains in the workspace, can see who is still focusing, encourage or message them, view progress, stay, or leave. Timer zero with a reflection saves automatically. Timer zero without a reflection or fuzzy point stops at 00:00 and prompts Reflect now or Finish now, with no silent save or notification. Everyone finishing does not kick members back to setup. Admin end returns everyone to setup and keeps the group and code. Admin delete exits everyone and invalidates the code.
