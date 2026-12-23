# StudyPulse

Study alone is easy to quit. Finish in a circle.

Adaptive learning + peer accountability for students whose real constraints are attention, energy, context and isolation — not missing content. Built for Cosmo Hacks, College+ division, solo entry by Eghosa.

## The loop

1. **Fast diagnostic** — course/topic, quick knowledge check, confidence, explanation style, plus energy, sleep, stress, time available and calendar constraint.
2. **Realistic plan** — deterministic rules (`lib/plan.js`) set session length and intensity. Low energy or poor sleep shortens the session; high stress dials intensity down and schedules recovery. Every decision lists its reason on screen. No AI decides your workload.
3. **Accountability circle** — create/join by room code, check in, see presence and progress pulses, gentle nudges, start together. Demo peers are clearly labelled so a solo judge demo is alive; real classmates join the same room code.
4. **Explain → Practice → Reflect** — explanation in your preferred style, adaptive-difficulty practice with immediate feedback, reflection on what still feels fuzzy feeds the next plan.
5. **Resource board** — past questions, concise notes, common pitfalls, "I'm stuck on X" matching by topic.
6. **Progress** — sessions, streak, gap closure, energy vs stress trend. If stress climbs, the plan gets lighter, not louder.

## Architecture

- Next.js App Router. `app/page.js` client UI, Ash/charcoal visual theme inspired by the VorTex portfolio reference, retaining the original lime brand accent in restrained highlights, warm off-white surfaces, Manrope/DM Sans stacks, and subtle motion.
- `lib/plan.js` — deterministic, explainable plan/burnout/adaptive-difficulty rules. Unit tested.
- `lib/content.js` — local explain/practice content for the MTH 101 sample course; honest fallback when no AI key.
- `app/api/ai` — Gemini explanation route; `GEMINI_API_KEY` stays server-side. Without it the app labels local-template mode.
- `app/api/circle` — circle presence/heartbeat/progress/messages/resources via polling.
- localStorage persistence + JSON export backup. No accounts in V1.

## Honest limitations

- Circle store is **in-memory** on the server instance: state resets on restart and does not scale across instances. Production path: Convex or Supabase realtime with the same room-code model.
- Burnout signals are self-reported sleep/stress/energy used only to lighten the plan. Not a medical diagnosis.
- Local practice bank covers the sample topics; Gemini mode explains any topic.

## Run

```bash
npm install
npm run dev     # http://localhost:3000
npm test
npm run build
```

Optional: set `GEMINI_API_KEY` in `.env.local` / Vercel env for AI explanations.

## AI disclosure

AI tools were used for planning, code assistance and review. Eghosa understands and can explain the implementation, including the deterministic plan rules, circle presence model and adaptive difficulty.

## Empty-state real app (23 Dec 2026 rebuild)

Default install starts with nobody there: no demo peers, sample progress, streak, chart, resources or circle members. First open is a welcome screen with 3 steps and sign-in options: local profile (name/email stored on device, explicitly not password authentication) or guest. Onboarding runs the diagnostic, then create-first-circle (generated room code, copy/share invite, waiting-for-peers empty state) or join by code. Board and Progress start empty; progress, streak and the energy/stress chart derive only from sessions the user actually completes (`lib/state.js`). Returning users go straight to the dashboard; sign out returns to welcome; a different name/guest after sign-out starts empty rather than inheriting data; reset clears profile and all local data (including the old v1 key). Demo peers/resources exist only behind explicit `?demo=true` with a banner and exit link.

## Dashboard restructure (23 Dec, design foundation)

Layout restructured, functionality kept: contextual greeting by time/name, date/course kicker, one focus topic, today-reality strip (energy/sleep/stress/time), charcoal circle-pulse hero with orbiting peers and ECG accent, adaptive plan card (minutes/intensity/why/burnout watch), daily summary from actual sessions only (honest empty state before the first finish), weak/gap bars (confidence, diagnostic, practice — unmeasured shown as not measured, never invented), circle activity/check-ins, progress summary. FORMA charcoal/off-white/ash with lime as accent only: no whole lime sections, no glass, no gradients, no blobs; restrained reveal/loading/transition motion, reduced-motion safe. Bottom floating pill nav, thumb primary CTA and secondary side drawer retained; mobile deliberately stacked.

Material field: diagnostic and Today accept pasted notes/past questions or text/PDF upload (`lib/material.js` extracts text from text-based PDFs, scanned PDFs honestly rejected — no OCR in V1). Stored locally today with word count; tomorrow the backend LLM receives it with the diagnostic under the StudyPulse DNA prompt. Courses are never hardcoded — the user brings the material.
