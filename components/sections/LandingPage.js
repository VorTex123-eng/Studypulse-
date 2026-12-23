'use client';
import { useEffect, useState } from 'react';

// Landing page. Route file: app/page.js renders this inside the shared shell.
// No bottom pill here. Sign in sits in the page.
const SLIDES = [
  { src: '/images/study-8199602.jpg', tag: 'The problem', caption: 'Studying alone is easy to put off.', alt: 'Three students resting their heads by a stack of books in a library' },
  { src: '/images/study-5940844.jpg', tag: 'The circle', caption: 'A small circle keeps you showing up.', alt: 'Five students talking around a table in a bright library' },
  { src: '/images/study-6684551.jpg', tag: 'The session', caption: 'Short sessions. Clear focus. Real progress.', alt: 'Students working through notes together at a table' },
  { src: '/images/study-7777667.jpg', tag: 'Recovery', caption: 'Rest is part of the plan, not a reward.', alt: 'Two students reading calmly at a round wooden table' },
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
      {SLIDES.map((s, i) => (
        <img key={s.src} src={s.src} alt={i === slide ? s.alt : ''} aria-hidden={i !== slide}
          className={i === slide ? 'on' : ''} loading={i === 0 ? 'eager' : 'lazy'} />
      ))}
      <div className="slide-caption" aria-live="polite">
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
  );
}

export default function LandingPage({ signin, setSignin, signInLocal, signInGuest, scrollToId }) {
  return (
    <div className="wrap landing-wrap">
      <div className="hero landing-hero" id="welcome">
        <div className="hero-grid">
          <div>
            <div className="kicker">Welcome to StudyPulse</div>
            <h1>Study alone is easy to quit.<br /><span className="hl">Finish in a circle.</span></h1>
            <p className="lede">Most students do not fail because notes are missing. They fail because studying alone is lonely, plans ignore tired days, and nobody notices when they stop.</p>
            <p className="lede">StudyPulse fixes that. A short check of your topic and your energy, a small circle of classmates, and one session you can actually finish.</p>
            <div className="hero-actions">
              <button className="btn lime hero-btn" onClick={() => scrollToId('signin')}>Start free</button>
              <button className="btn ghost hero-btn" onClick={signInGuest}>Continue as guest</button>
            </div>
            <p className="muted small">No account needed to look around. Your name stays on this device.</p>
          </div>
          <LandingSlideshow />
        </div>
      </div>

      <section id="how">
        <div className="section-no">HOW IT WORKS</div><h2 className="mega">Four steps, one finished session</h2>
        <div className="grid how-grid">
          <div className="card"><div className="step-no">01</div><h3>Diagnostic</h3><p className="muted">Add your course and topic. Answer a few quick questions. Say how your energy, sleep and stress look today. Bring your own notes or past questions.</p></div>
          <div className="card"><div className="step-no">02</div><h3>Circle</h3><p className="muted">Create a room code or join with one. Two to five classmates, same topic. Check in, see who is here, start together.</p></div>
          <div className="card"><div className="step-no">03</div><h3>Session</h3><p className="muted">A session sized for your day, not a fantasy. Learn, practise with feedback, and watch your circle move with you.</p></div>
          <div className="card"><div className="step-no">04</div><h3>Reflect</h3><p className="muted">Write down what still feels fuzzy. That becomes the focus of your next session, so gaps close one by one.</p></div>
        </div>
      </section>

      <section id="features">
        <div className="section-no">WHY IT WORKS</div><h2 className="mega">Built for real student days</h2>
        <div className="grid">
          <div className="card"><h3>A plan that fits today</h3><p className="muted">Low energy means a shorter, lighter session. High stress means a gentler one. The plan explains itself, so you can trust it.</p></div>
          <div className="card"><h3>People who notice</h3><p className="muted">Presence, progress and gentle check-ins. It is harder to quietly disappear when your circle started with you.</p></div>
          <div className="card"><h3>Recovery counts</h3><p className="muted">Sleep and stress change the plan. Rest blocks are scheduled, not earned. Burnout watch keeps the load honest.</p></div>
          <div className="card"><h3>Your own material</h3><p className="muted">Paste notes or past questions, or upload a text PDF. StudyPulse works from what your lecturer actually set.</p></div>
        </div>
        <div className="card dark who-card">
          <div className="kicker" style={{ color: '#a7a7ae' }}>Who it is for</div>
          <h3 className="who-title">University students with big classes, small time and tired evenings.</h3>
          <p style={{ color: '#c9c9cf' }}>If you keep planning four hour sessions and doing none, this is for you. If study groups keep dying after one week, this is for you. Start with one topic, one circle, one finished session.</p>
          <button className="btn lime" onClick={() => scrollToId('signin')}>Create your circle</button>
        </div>
      </section>

      <section id="signin">
        <div className="section-no">START HERE</div><h2 className="mega">Sign in</h2>
        <div className="grid">
          <form className="card" onSubmit={signInLocal}>
            <h3>Continue with name &amp; email</h3>
            <label>Your name</label>
            <input placeholder="e.g. Eghosa" value={signin.name} onChange={e => setSignin({ ...signin, name: e.target.value })} required />
            <label>Email (optional)</label>
            <input type="email" placeholder="you@university.edu" value={signin.email} onChange={e => setSignin({ ...signin, email: e.target.value })} />
            <button className="btn lime" type="submit">Continue with local profile</button>
          </form>
          <div className="card dark">
            <h3>Just looking?</h3>
            <p>Start now. Add your name later if you want.</p>
            <button className="btn lime" onClick={signInGuest}>Continue as guest</button>
            <p className="small" style={{ color: '#bdbdc4' }}><a href="/?demo=true" style={{ color: '#d7fb6e' }}>Demo mode</a></p>
          </div>
        </div>
      </section>
      <footer>StudyPulse · Photos from Pexels</footer>
    </div>
  );
}
