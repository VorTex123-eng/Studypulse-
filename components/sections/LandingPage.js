'use client';
import { useEffect, useState } from 'react';
import { accountHref } from '../../lib/accountRoute.js';

// Landing page. Route file: app/page.js renders this inside the shared shell.
// No bottom pill or account form here. Sign up / sign in links go to the
// dedicated account.html page, like a real application.
const SLIDES = [
  { src: '/images/study-8199602.jpg', tag: 'The problem', caption: 'Studying alone is easy to put off.', alt: 'Three students resting their heads by a stack of books in a library' },
  { src: '/images/study-5940844.jpg', tag: 'The circle', caption: 'A few classmates can make it easier to start.', alt: 'Five students talking around a table in a bright library' },
  { src: '/images/study-6684551.jpg', tag: 'The session', caption: 'Work through one topic at a time.', alt: 'Students working through notes together at a table' },
  { src: '/images/study-7777667.jpg', tag: 'Recovery', caption: 'If you need a break, the plan makes room for it.', alt: 'Two students reading calmly at a round wooden table' },
];
function LandingSlideshow() {
  const [slide, setSlide] = useState(0);
  const [paused, setPaused] = useState(false);
  useEffect(() => {
    if (paused) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const iv = setInterval(() => setSlide(v => (v + 1) % SLIDES.length), 4000);
    return () => clearInterval(iv);
  }, [paused]);
  const go = (n) => setSlide(((n % SLIDES.length) + SLIDES.length) % SLIDES.length);
  return (
    <div className="slideshow" role="region" aria-roledescription="carousel" aria-label="Students studying together"
      onMouseEnter={() => setPaused(true)} onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)} onBlur={() => setPaused(false)}>
      <div className="slide-stage">
        {SLIDES.map((s, i) => (
          <img key={s.src} src={s.src} alt={i === slide ? s.alt : ''} aria-hidden={i !== slide}
            className={i === slide ? 'on' : ''} loading={i === 0 ? 'eager' : 'lazy'} />
        ))}
      </div>
      <div className="slide-bar">
        <div className="slide-caption" aria-live="polite" key={slide}>
          <span>{SLIDES[slide].tag}</span>
          <b>{SLIDES[slide].caption}</b>
        </div>
        <div className="slide-controls">
          <button type="button" aria-label="Previous photo" onClick={() => go(slide - 1)}>←</button>
          <div className="slide-dots">
            {SLIDES.map((s, i) => (
              <button key={s.src} type="button" className={i === slide ? 'on' : ''}
                aria-label={`Show photo ${i + 1}: ${s.tag}`} aria-current={i === slide || undefined}
                onClick={() => go(i)} />
            ))}
          </div>
          <button type="button" aria-label="Next photo" onClick={() => go(slide + 1)}>→</button>
        </div>
      </div>
    </div>
  );
}

export default function LandingPage({ signInGuest, accountRoute }) {
  return (
    <div className="wrap landing-wrap">
      <div className="hero landing-hero" id="welcome">
        <div className="hero-grid">
          <div className="landing-copy">
            <div className="kicker landing-rise landing-rise-1"><span className="hl-dot" aria-hidden="true" />Welcome to StudyPulse</div>
            <h1><span className="landing-line landing-rise landing-rise-2">Study alone is easy to quit.</span><span className="hl landing-line landing-rise landing-rise-3">Finish in a circle.</span></h1>
            <p className="lede landing-rise landing-rise-4">Having notes is one thing. Sitting down to study them is another. It is easy to put it off when you are on your own, especially after a long day.</p>
            <p className="lede landing-rise landing-rise-5">StudyPulse gives you a place to start: add the material for your course, set how much time and energy you have today, then work through a session. You can also invite classmates if studying with other people helps you stay at it.</p>
            <div className="hero-actions landing-rise landing-rise-6">
              <a className="btn lime hero-btn" href={accountHref({ mode: 'create', join: accountRoute?.join })}>Start free</a>
              <button className="btn ghost hero-btn" onClick={signInGuest}>Continue as guest</button>
            </div>
            <p className="muted small landing-rise landing-rise-6">No account needed to look around. Create one when you want your work on another phone. Already have one? <a className="landing-account-link" href={accountHref({ mode: 'login', join: accountRoute?.join })}>Sign in</a>.</p>
          </div>
          <LandingSlideshow />
        </div>
      </div>

      <section id="how">
        <div className="section-no">How it works</div><h2 className="mega">From your notes to a finished session</h2>
        <div className="grid how-grid">
          <div className="card"><h3>Diagnostic / Upload materials</h3><p className="muted">Upload notes or past questions. Add your course, topic, energy and time. Find it in the side menu after sign-in.</p></div>
          <div className="card"><h3>Circle</h3><p className="muted">Create a room code or join with one. Two to five classmates, same topic. Check in, see who is here, start together.</p></div>
          <div className="card"><h3>Session</h3><p className="muted">A session sized for your day, not a fantasy. Learn, practise with feedback, and watch your circle move with you.</p></div>
          <div className="card"><h3>Reflect</h3><p className="muted">Write down what still feels fuzzy. That becomes the focus of your next session, so gaps close one by one.</p></div>
        </div>
      </section>

      <section id="features">
        <div className="section-no">Why it works</div><h2 className="mega">A study plan that takes today into account</h2>
        <div className="grid">
          <div className="card"><h3>A plan that fits today</h3><p className="muted">If your energy is low, the plan gets shorter. If you are stressed or short on sleep, it reduces the load and leaves room for a break. You can see why it made those choices.</p></div>
          <div className="card"><h3>People who notice</h3><p className="muted">You can see who has joined, how far people have got and whether they have checked in. It gives the group a reason to come back without forcing anyone to study together.</p></div>
          <div className="card"><h3>Recovery counts</h3><p className="muted">Your sleep, stress and energy affect the session length. If the day looks rough, StudyPulse can add a break instead of pushing you through a long session.</p></div>
          <div className="card"><h3>Your own material</h3><p className="muted">In Diagnostic, paste notes or past questions, or upload a PDF, DOCX or TXT file. That is how StudyPulse learns what your lecturer actually set and what you need to fix first.</p></div>
        </div>
        <div className="card dark who-card">
          <div className="kicker" style={{ color: '#a7a7ae' }}>Who it is for</div>
          <h3 className="who-title">University students with big classes, small time and tired evenings.</h3>
          <p style={{ color: '#c9c9cf' }}>It may help if you keep making study plans that are too long to follow, or if your study group usually goes quiet after a few days. Start with a topic and a session you can manage. Invite people if you want to.</p>
          <a className="btn lime" href={accountHref({ mode: 'create', next: '/circle.html', join: accountRoute?.join })}>Create your circle</a>
        </div>
      </section>

      <section id="signin">
        <div className="section-no">Start here</div><h2 className="mega">Your account, on its own page</h2>
        <p className="sub">Create an account or sign in on the account page. No forms squeezed into menus.</p>
        <div className="grid signin-grid">
          <div className="card account-entry-card">
            <h3>New to StudyPulse?</h3>
            <p className="muted">Create an account so your diagnostic, circle and progress follow you to another phone.</p>
            <div className="account-entry-actions">
              <a className="btn lime" href={accountHref({ mode: 'create', join: accountRoute?.join })}>Create account</a>
              <a className="btn ghost" href={accountHref({ mode: 'login', join: accountRoute?.join })}>Sign in</a>
            </div>
          </div>
          <div className="card dark">
            <h3>Guest first is fine</h3>
            <p>Start as guest, upload your material, join a circle. When you create an account later, that same diagnostic, circle and progress are kept. Nothing starts again.</p>
            <button className="btn lime" onClick={signInGuest}>Continue as guest</button>
          </div>
        </div>
      </section>
      <footer>StudyPulse · Photos from Pexels</footer>
    </div>
  );
}
