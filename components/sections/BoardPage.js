'use client';
import { useMemo, useState } from 'react';
// Board page. Route file: app/board/page.js
// Visual identity: a pinned wall of resource cards, not a dashboard grid.
export default function BoardPage({ s, up, topic, stuck, setStuck, resKind, setResKind, resTitle, setResTitle, resources, addResource, askCircle, markResource, boardMsg, summarisePitfalls, aiBusy, actionBusy }) {
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState('all');
  const counts = resources.reduce((acc, r) => ({ ...acc, [r.kind]: (acc[r.kind] || 0) + 1 }), {});
  const kindLabel = { 'past-question': 'Past questions', note: 'Notes', pitfall: 'Common mistakes', stuck: 'Stuck points' };
  const visible = useMemo(() => resources.filter(r => {
    const hay = `${r.title || ''} ${r.topic || ''} ${r.by || ''} ${kindLabel[r.kind] || r.kind}`.toLowerCase();
    return (filter === 'all' || r.kind === filter) && hay.includes(query.trim().toLowerCase());
  }), [resources, filter, query]);
  const marks = s.boardMarks || {};
  const contentKey = (r) => `${r.kind}|${String(r.title || '').trim().toLowerCase()}|${r.by || ''}`;
  const toggleMark = (r, key) => { const id = r.id || r.title; const ck = contentKey(r); const current = marks[id] || marks[ck] || {}; up({ boardMarks: { ...marks, [id]: { ...current, [key]: !current[key] }, [ck]: { ...current, [key]: !current[key] } } }); markResource?.(r, key, !current[key]); };
  return (
    <div className="section-page board-page">
      <header className="page-hero board-hero">
        <div className="page-breadcrumb"><span>StudyPulse</span><i>/</i><b>Board</b><em>{s.course || 'Your course'}{topic ? ` · ${topic}` : ''}</em></div>
        <div className="board-hero-grid">
          <div>
            <div className="page-eyebrow">Shared wall</div>
            <h1>Board</h1>
            <p className="page-purpose">Circle resource board. Past questions, useful notes and the mistakes your circle should not repeat.</p>
            <div className="board-kind-row" aria-label="Filter board by type">
              <button type="button" className={filter === 'all' ? 'on' : ''} aria-pressed={filter === 'all'} onClick={() => setFilter('all')}><b>{resources.length}</b>All</button>
              {Object.entries(kindLabel).map(([kind, label]) => (
                <button type="button" key={kind} className={filter === kind ? 'on' : ''} aria-pressed={filter === kind} onClick={() => setFilter(kind)}><b>{counts[kind] || 0}</b>{label}</button>
              ))}
            </div>
          </div>
          <div className="board-pin-preview" aria-hidden="true">
            <div className="pin-card pin-one"><i /><span>Past question</span><b>Pin what helped</b></div>
            <div className="pin-card pin-two"><i /><span>Common mistake</span><b>Warn the circle</b></div>
            <div className="pin-card pin-three"><i /><span>Stuck point</span><b>Ask clearly</b></div>
          </div>
        </div>
      </header>
      <section className="page-section board-content" id="board-add">
        <div className="board-tools card">
          <div>
            <label htmlFor="board-search">Search the board</label>
            <input id="board-search" type="search" maxLength="100" placeholder="Search title, topic or person" value={query} onChange={e => setQuery(e.target.value.slice(0, 100))} />
          </div>
          <p className="muted small" role="status">{visible.length} of {resources.length} shown{filter === 'pitfall' ? '. Common mistakes are the pitfalls your circle pinned.' : ''}</p>
          {(query || filter !== 'all') && <button type="button" className="btn ghost" onClick={() => { setQuery(''); setFilter('all'); }}>Clear search and filter</button>}
        </div>
        <div className="board-layout">
          <aside className="card board-add-card">
            <div className="kicker">Add to the wall</div>
            <h2>Share one useful thing</h2>
            <label htmlFor="board-stuck">I am stuck on</label>
            <input id="board-stuck" maxLength="200" placeholder="The exact point where I got stuck" value={stuck} onChange={e => setStuck(e.target.value.slice(0, 200))} onKeyDown={e => { if (e.key === 'Enter' && stuck.trim()) askCircle(); }} />
            <button type="button" className="btn ghost board-inline-btn" disabled={!stuck.trim() || actionBusy === 'ask-circle'} onClick={askCircle}>{actionBusy === 'ask-circle' ? 'Posting…' : 'Ask the circle'}</button>
            <label htmlFor="resource-kind">Add resource</label>
            <select id="resource-kind" value={resKind} onChange={e => setResKind(e.target.value)}>
              <option value="past-question">Past question</option>
              <option value="note">Concise note</option>
              <option value="pitfall">Common mistake</option>
            </select>
            <label htmlFor="resource-title">Resource title</label>
            <input id="resource-title" maxLength="220" placeholder="Title / question text" value={resTitle} onChange={e => setResTitle(e.target.value.slice(0, 220))} onKeyDown={e => { if (e.key === 'Enter' && resTitle.trim()) addResource(); }} />
            <button type="button" className="btn lime board-inline-btn" disabled={!resTitle.trim() || actionBusy === 'add-resource'} onClick={addResource}>{actionBusy === 'add-resource' ? 'Adding…' : 'Add to board'}</button>
            {boardMsg && <p className="board-msg" role="status">{boardMsg}</p>}
          </aside>
          <div className="board-wall" aria-live="polite">
            <article className="card pitfalls-card">
              <div className="kicker">Common mistakes</div>
              <h2>What keeps catching the circle</h2>
              <p className="muted small">Summarised only from items pinned on this board. {s.aiConsent ? '' : 'AI is off, so this lists your pinned mistakes locally.'}</p>
              <button type="button" className="btn lime" disabled={aiBusy === 'pitfalls' || resources.length === 0} onClick={summarisePitfalls}>
                {aiBusy === 'pitfalls' ? 'Summarising…' : 'Summarise common mistakes'}
              </button>
              {s.pitfallsSummary && (
                <div className="ai-result" role="status">
                  <span className="pill lime">{s.pitfallsSummary.mode}</span>
                  {s.pitfallsSummary.pitfalls?.length
                    ? <ul className="why">{s.pitfallsSummary.pitfalls.map((x, i) => <li key={i}>{x}</li>)}</ul>
                    : <p className="muted small">No common mistakes pinned yet. Add one to the board first.</p>}
                </div>
              )}
            </article>
            {resources.length === 0 && (
              <div className="board-empty"><span className="board-empty-pin" aria-hidden="true" /><h2>Board is empty</h2><p>Add the first one for {topic || 'your topic'}.</p><small>One past question is enough to start the wall.</small></div>
            )}
            {resources.length > 0 && visible.length === 0 && (
              <div className="board-empty"><span className="board-empty-pin" aria-hidden="true" /><h2>No matches</h2><p>Nothing on the board matches that search.</p><button type="button" className="btn ghost" onClick={() => { setQuery(''); setFilter('all'); }}>Show everything</button></div>
            )}
            {visible.map((r, i) => {
              const id = r.id || r.title;
              const localMark = marks[id] || marks[contentKey(r)] || {}; const mark = { ...localMark, resolved: r.resolved ?? localMark.resolved };
              return (
              <article className={`resource-card kind-${r.kind} ${mark.resolved ? 'resolved' : ''}`} key={id} style={{ '--tilt': `${(i % 3) - 1}deg` }}>
                <span className="resource-pin" aria-hidden="true" />
                <div className="resource-card-top"><span className={`pill ${r.kind === 'stuck' ? 'lime' : ''}`}>{kindLabel[r.kind] || r.kind}</span>{r.topic && <span className="pill">{r.topic}</span>}</div>
                <h2>{r.title}</h2><p>by {r.by || 'Circle member'}</p>
                <div className="resource-actions">
                  <button type="button" className="btn ghost small-btn" aria-pressed={Boolean(mark.helpful)} onClick={() => toggleMark(r, 'helpful')}>{mark.helpful ? 'Helpful ✓' : 'Helpful'}{r.helpfulCount ? ` (${r.helpfulCount})` : ''}</button>
                  <button type="button" className="btn ghost small-btn" aria-pressed={Boolean(mark.resolved)} onClick={() => toggleMark(r, 'resolved')}>{mark.resolved ? 'Resolved ✓' : 'Mark resolved'}</button>
                </div>
              </article>);})}
          </div>
        </div>
      </section>
    </div>
  );
}
