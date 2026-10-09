// Processes 3, 4 and 5: automatic and guided insights whiteboards, with follow-up Q&A.
import { useState } from 'react';
import { api, type InsightsWidget } from '../api';
import { useSpace } from '../App';
import { ListEditor, Prose, StatusBadge, WidgetFrame } from './common';
import Whiteboard from './Whiteboard';

export default function InsightsView() {
  const { space, run } = useSpace();
  const [selected, setSelected] = useState<string[]>([]); // selected_pages
  const [areas, setAreas] = useState<string[]>(['']); // focus_areas
  const [cols, setCols] = useState(1);
  const widgets = space.widgets.filter((w): w is InsightsWidget => w.kind === 'insights').slice().reverse();
  const noDocs = !space.pages.length;

  return (
    <div>
      <div className="launch-grid">
        <div className="card">
          <h3>Automatic insights</h3>
          <p className="muted small">Discovers three main themes across all {space.pages.length} documents and writes sticky notes per source plus an overall synthesis.</p>
          <button className="primary" disabled={noDocs} onClick={() => run(() => api.autoInsights(space.id))}>Run insights analysis</button>
        </div>
        <div className="card">
          <h3>Guided insights</h3>
          <div className="guided">
            <div>
              <div className="sidebar-label">1. Select documents</div>
              <div className="page-checklist">
                {space.pages.map((p) => (
                  <label key={p.id} className="check">
                    <input type="checkbox" checked={selected.includes(p.id)}
                      onChange={(e) => setSelected(e.target.checked ? [...selected, p.id] : selected.filter((x) => x !== p.id))} />
                    {p.title}
                  </label>
                ))}
                {!noDocs && (
                  <button className="ghost small" onClick={() => setSelected(selected.length === space.pages.length ? [] : space.pages.map((p) => p.id))}>
                    {selected.length === space.pages.length ? 'Select none' : 'Select all'}
                  </button>
                )}
              </div>
            </div>
            <div>
              <div className="sidebar-label">2. Areas of interest</div>
              <ListEditor items={areas} onChange={setAreas} placeholder="e.g. onboarding experience" />
            </div>
          </div>
          <button className="primary" disabled={!selected.length || !areas.some((a) => a.trim())}
            onClick={() => run(() => api.guidedInsights(space.id, selected, areas.filter((a) => a.trim())))}>
            Run guided analysis
          </button>
        </div>
      </div>

      <div className="toolbar">
        <strong>Whiteboards</strong>
        <span className="muted small">Create several to compare.</span>
        <div className="spacer" />
        <span className="muted small">Columns</span>
        {[1, 2].map((n) => <button key={n} className={`small ${cols === n ? 'active' : ''}`} onClick={() => setCols(n)}>{n}</button>)}
      </div>
      {!widgets.length && <div className="empty">No whiteboards yet.</div>}
      <div className="widget-grid" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}>
        {widgets.map((w) => <InsightsCard key={w.id} w={w} />)}
      </div>
    </div>
  );
}

function InsightsCard({ w }: { w: InsightsWidget }) {
  const { space, run, openPage } = useSpace();
  const [note, setNote] = useState<string | null>(null);
  const [q, setQ] = useState('');
  const sel = w.stickyNotes.find((n) => n.id === note);
  const pageNames = w.mode === 'guided' ? w.selectedPageIds.map((id) => space.pages.find((p) => p.id === id)?.title ?? '(removed)') : [];

  return (
    <WidgetFrame
      title={w.title}
      subtitle={`${w.mode === 'auto' ? 'Automatic' : 'Guided'} · ${new Date(w.createdAt).toLocaleString()}${pageNames.length ? ` · ${pageNames.length} docs` : ''}`}
      status={w.status} progress={w.progress} error={w.error}
      actions={<>
        <button className="ghost small" title="Run again with the same inputs (new whiteboard)" onClick={() => run(() => api.rerun(space.id, w.id))}>Regenerate</button>
        <button className="ghost small danger" onClick={() => confirm('Delete this whiteboard?') && run(() => api.deleteWidget(space.id, w.id))}>Delete</button>
      </>}
    >
      {w.topics.length > 0 && (
        <div className="topics">
          {w.mode === 'auto' ? 'Themes:' : 'Focus areas:'} {w.topics.map((t) => <span key={t} className="chip static">{t}</span>)}
        </div>
      )}
      {w.status === 'done' && (
        <>
          <div className="wb-layout">
            <Whiteboard widget={w} selectedNote={note} onSelectNote={setNote}
              onMoved={(notes, groups) => void api.moveNotes(space.id, w.id, notes, groups)} />
            {sel && (
              <div className="inspector">
                <div className="sidebar-label">Sticky note · {sel.theme}</div>
                <p><strong>{sel.text}</strong></p>
                {sel.sourceExcerpt && <blockquote>{sel.sourceExcerpt}</blockquote>}
                {sel.sourcePageId && <button className="small" onClick={() => openPage(sel.sourcePageId!, sel.sourceExcerpt)}>Open “{sel.sourcePageTitle}”</button>}
              </div>
            )}
          </div>
          <div className="card summary-box">
            <div className="sidebar-label">Synthesis</div>
            <Prose text={w.topicSummary} />
          </div>
          <details>
            <summary className="muted small">Supporting passages</summary>
            {Object.entries(w.supporting).map(([t, links]) => (
              <div key={t}>
                <strong>{t}</strong>
                {links.map((l) => (
                  <div key={l.chunkId} className="passage" onClick={() => openPage(l.pageId, l.excerpt)}>
                    <em>{l.pageTitle}</em> — {l.excerpt.slice(0, 220)}{l.excerpt.length > 220 ? '…' : ''}
                  </div>
                ))}
              </div>
            ))}
          </details>

          {/* Process 5: follow-up Q&A on this whiteboard */}
          <div className="followups">
            <div className="sidebar-label">Ask about these insights</div>
            {w.followups.map((f) => (
              <div key={f.id} className="turn">
                <div className="bubble user">{f.question}</div>
                <div className="bubble bot">
                  {f.status === 'running' && <StatusBadge status="running" label="thinking…" />}
                  {f.error && <div className="error">{f.error}</div>}
                  {f.answer && <Prose text={f.answer} />}
                </div>
              </div>
            ))}
            <div className="composer">
              <input value={q} placeholder="e.g. Which theme affects the most people?" onChange={(e) => setQ(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter' && q.trim()) { const v = q; setQ(''); void run(() => api.followup(space.id, w.id, v)); } }} />
              <button disabled={!q.trim()} onClick={() => { const v = q; setQ(''); void run(() => api.followup(space.id, w.id, v)); }}>Ask</button>
            </div>
          </div>
        </>
      )}
    </WidgetFrame>
  );
}
