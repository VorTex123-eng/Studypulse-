# StudyPulse

Study alone is easy to quit. Finish in a circle.

StudyPulse helps students plan a session that fits the day they are having, then study with a small circle that keeps them going. It looks at the topic, energy, sleep, stress and time available. It does not just throw more content at the student.

Built for Cosmo Hacks, College+ division. Solo entry by Eghosa.

## How it works

1. **Diagnostic.** Add your course, topic, notes or past questions. Answer a few quick questions. Say how you feel today.
2. **Plan.** Simple rules set the session length and intensity. Low energy means a shorter session. High stress means a gentler one, with time to rest.
3. **Circle.** Create a room code or join with one. Classmates can check in, share progress and start together.
4. **Session.** Learn, practise, then write down what still feels fuzzy.
5. **Board.** Share past questions, notes and common mistakes. Say where you are stuck.
6. **Progress.** Finished sessions build your streak and show your energy and stress over time.

## Tech

- Next.js App Router.
- Next.js, so there are no hand written .html files. Each `page.js` below compiles to its own HTML page at its own address.
- `components/StudyPulseApp.js` is only the shared shell: state, header, side drawer, bottom pill and floating button. No section screen code lives there.
- `lib/plan.js` has the plan rules. They are simple and tested.
- `lib/content.js` has local practice content for sample topics.
- `app/api/ai` calls Gemini when `GEMINI_API_KEY` is set on the server.
- `app/api/circle` handles circle presence, messages and resources.
- Progress is saved in localStorage. You can export a backup.

The design uses charcoal, off-white, ash and lime. Lime is an accent, not a full background. The bottom pill keeps the main sections near your thumb.

## File map

One file per page. Open the file, see that page.

| Page | Address | Route file | Screen code |
|---|---|---|---|
| Landing | `/` | `app/page.js` | `components/sections/LandingPage.js` |
| Diagnostic | `/diagnostic` | `app/diagnostic/page.js` | `components/sections/DiagnosticPage.js` |
| Today | `/today` | `app/today/page.js` | `components/sections/TodayPage.js` |
| Circle | `/circle` | `app/circle/page.js` | `components/sections/CirclePage.js` |
| Session | `/session` | `app/session/page.js` | `components/sections/SessionPage.js` |
| Board | `/board` | `app/board/page.js` | `components/sections/BoardPage.js` |
| Progress | `/progress` | `app/progress/page.js` | `components/sections/ProgressPage.js` |

Shared pieces: `components/StudyPulseApp.js` (shell and state), `components/controls.js` (segmented and stepper inputs), `components/MaterialField.js` (notes box), `app/globals.css` (all styling), `lib/` (plan rules, content, state, material reading), `app/api/` (circle and AI routes).

## Limits

- Circle data is kept in server memory for now. It resets when the server restarts. Convex or Supabase would be the next step.
- Sleep, stress and energy are self reported. They only change the plan. This is not medical advice.
- Local practice covers sample topics. Gemini can explain other topics when a key is set.
- Scanned PDFs are not supported yet. Paste the text instead.

## Run it

```bash
npm install
npm run dev
npm test
npm run build
```

Set `GEMINI_API_KEY` in `.env.local` or Vercel if you want AI explanations.

## Photos

The landing page slideshow uses real photos from Pexels. No AI pictures.

- `public/images/study-8199602.jpg`, https://www.pexels.com/photo/8199602/
- `public/images/study-5940844.jpg`, https://www.pexels.com/photo/5940844/
- `public/images/study-6684551.jpg`, https://www.pexels.com/photo/6684551/
- `public/images/study-7777667.jpg`, https://www.pexels.com/photo/7777667/

## AI disclosure

AI tools helped with planning, code and review. Eghosa understands the plan rules, circle model and adaptive difficulty, and can explain them.

## Notes

The app starts empty. There are no sample users or fake progress. Demo peers only show with `?demo=true`.

Your material stays on your device for now. The backend will send it to the LLM with your diagnostic when that part is wired up.
