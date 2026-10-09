// Processes 6, 7 and 8: import app reviews, then automatic or guided pain point trackers.
import { useState } from 'react';
import { CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { api, type PainPointWidget, type ReviewSet } from '../api';
import { useSpace } from '../App';
import { ListEditor, StatusBadge, WidgetFrame } from './common';
import Sheet from './Sheet';

const SERIES = ['#2a6fdb', '#d9480f', '#2b8a3e', '#9c36b5', '#e8590c', '#0b7285', '#c2255c', '#5c940d', '#495057', '#1864ab', '#a61e4d', '#364fc7'];

export default function PainPointsView() {
  const { space, run } = useSpace();
  const [query, setQuery] = useState('');
  const [country, setCountry] = useState('us');
  const [pages, setPages] = useState(10);
  const ready = space.reviewSets.filter((r) => r.status === 'done');
  const [rsId, setRsId] = useState('');
  const [cats, setCats] = useState<string[]>(['']);
  const [cols, setCols] = useState(1);
  const reviewSetId = ready.some((r) => r.id === rsId) ? rsId : ready[0]?.id ?? '';
  const widgets = space.widgets.filter((w): w is PainPointWidget => w.kind === 'painpoints').slice().reverse();

  return (
    <div>
      <div className="launch-grid three">
        {/* Process 6 */}
        <div className="card">
          <h3>Import app reviews</h3>
          <p className="muted small">Pulls the most recent App Store reviews with rating and date.</p>
          <input placeholder="App name, App Store URL, or id" value={query} onChange={(e) => setQuery(e.target.value)} />
          <div className="row">
            <label className="small">Country <input className="tiny" value={country} maxLength={2} onChange={(e) => setCountry(e.target.value)} /></label>
            <label className="small">Pages (50 each) <input className="tiny" type="number" min={1} max={10} value={pages} onChange={(e) => setPages(Number(e.target.value))} /></label>
          </div>
          <button className="primary" disabled={!query.trim()} onClick={() => run(() => api.importReviews(space.id, query, country, pages))}>Import reviews</button>
          <div className="review-sets">
            {space.reviewSets.map((r) => <ReviewSetRow key={r.id} rs={r} />)}
          </div>
        </div>
        {/* Process 7 */}
        <div className="card">
          <h3>Automatic pain point tracker</h3>
          <p className="muted small">Clusters review passages, names overarching pain points, and counts them over time.</p>
          <ReviewSetPicker sets={ready} value={reviewSetId} onChange={setRsId} />
          <button className="primary" disabled={!reviewSetId} onClick={() => run(() => api.painPoints(space.id, reviewSetId, []))}>Run tracker</button>
        </div>
        {/* Process 8 */}
        <div className="card">
          <h3>Guided pain point tracker</h3>
          <p className="muted small">Specify the categories to track; the analysis focuses on issues within them.</p>
          <ReviewSetPicker sets={ready} value={reviewSetId} onChange={setRsId} />
          <ListEditor items={cats} onChange={setCats} placeholder="e.g. login problems" />
          <button className="primary" disabled={!reviewSetId || !cats.some((c) => c.trim())}
            onClick={() => run(() => api.painPoints(space.id, reviewSetId, cats.filter((c) => c.trim())))}>Run guided tracker</button>
        </div>
      </div>

      <div className="toolbar">
        <strong>Trackers</strong>
        <span className="muted small">Create several with different guidance to compare.</span>
        <div className="spacer" />
        <span className="muted small">Columns</span>
        {[1, 2].map((n) => <button key={n} className={`small ${cols === n ? 'active' : ''}`} onClick={() => setCols(n)}>{n}</button>)}
      </div>
      {!widgets.length && <div className="empty">No trackers yet. Import reviews, then run a tracker.</div>}
      <div className="widget-grid" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}>
        {widgets.map((w) => <TrackerCard key={w.id} w={w} />)}
      </div>
    </div>
  );
}

function ReviewSetPicker({ sets, value, onChange }: { sets: ReviewSet[]; value: string; onChange: (v: string) => void }) {
  if (!sets.length) return <div className="muted small">Import reviews first.</div>;
  return (
    <select value={value} onChange={(e) => onChange(e.target.value)}>
      {sets.map((r) => <option key={r.id} value={r.id}>{r.appName} ({r.reviews.length} reviews, {r.appTarget.country.toUpperCase()})</option>)}
    </select>
  );
}

function ReviewSetRow({ rs }: { rs: ReviewSet }) {
  const { space, run } = useSpace();
  const dates = rs.reviews.map((r) => r.date).sort();
  const avg = rs.reviews.reduce((s, r) => s + r.rating, 0) / (rs.reviews.length || 1);
  return (
    <details className="review-set">
      <summary>
        <StatusBadge status={rs.status} label={rs.status === 'running' ? 'importing' : undefined} />{' '}
        <strong>{rs.appName ?? rs.appTarget.query}</strong>{' '}
        {rs.status === 'done' && <span className="muted small">{rs.reviews.length} reviews · {avg.toFixed(1)}★ · {dates[0]?.slice(0, 10)} → {dates.at(-1)?.slice(0, 10)}</span>}
        {rs.error && <span className="error small"> {rs.error}</span>}
      </summary>
      <div className="review-list">
        {rs.reviews.slice(0, 100).map((r) => (
          <div key={r.id} className="review">
            <span className="stars">{'★'.repeat(r.rating)}{'☆'.repeat(5 - r.rating)}</span> <span className="muted small">{r.date.slice(0, 10)}</span>
            <div><strong>{r.title}</strong> {r.text}</div>
          </div>
        ))}
      </div>
      <button className="ghost small danger" onClick={() => confirm('Remove these reviews?') && run(() => api.deleteReviews(space.id, rs.id))}>Remove</button>
    </details>
  );
}

function TrackerCard({ w }: { w: PainPointWidget }) {
  const { space, run } = useSpace();
  const [hidden, setHidden] = useState<string[]>([]);
  const data = w.counts?.rows.map((r) => ({ period: r.period, ...r.counts })) ?? [];
  return (
    <WidgetFrame
      title={w.title}
      subtitle={`${w.mode === 'auto' ? 'Automatic' : 'Guided'} · ${new Date(w.createdAt).toLocaleString()}${w.chunkCount ? ` · ${w.chunkCount} chunks in ${w.clusterCount} clusters` : ''}`}
      status={w.status} progress={w.progress} error={w.error}
      actions={<>
        <button className="ghost small" title="Run again with the same inputs (new tracker)" onClick={() => run(() => api.rerun(space.id, w.id))}>Regenerate</button>
        <button className="ghost small danger" onClick={() => confirm('Delete this tracker?') && run(() => api.deleteWidget(space.id, w.id))}>Delete</button>
      </>}
    >
      {w.targetCategories.length > 0 && (
        <div className="topics">Categories: {w.targetCategories.map((c) => <span key={c} className="chip static">{c}</span>)}</div>
      )}
      {w.status === 'done' && w.counts && (
        <>
          <div className="chart">
            <ResponsiveContainer width="100%" height={260}>
              <LineChart data={data} margin={{ top: 8, right: 16, left: -12, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e5e5e5" />
                <XAxis dataKey="period" fontSize={11} />
                <YAxis allowDecimals={false} fontSize={11} />
                <Tooltip />
                <Legend wrapperStyle={{ fontSize: 12, cursor: 'pointer' }}
                  onClick={(e) => { const k = String(e.dataKey); setHidden(hidden.includes(k) ? hidden.filter((h) => h !== k) : [...hidden, k]); }} />
                {w.counts.columns.map((c, i) => (
                  <Line key={c} type="monotone" dataKey={c} stroke={SERIES[i % SERIES.length]} strokeWidth={2} dot={{ r: 2 }} hide={hidden.includes(c)} />
                ))}
              </LineChart>
            </ResponsiveContainer>
          </div>
          <Sheet table={w.counts} name={w.title} />
          <details open={w.painPoints.length <= 8}>
            <summary className="muted small">{w.mode === 'auto' ? 'Pain points' : 'Issues within categories'} ({w.painPoints.length})</summary>
            <div className="pp-list">
              {w.painPoints.map((pp) => (
                <div key={pp.name} className="pp">
                  <div><strong>{pp.name}</strong>{pp.category && <span className="chip static">{pp.category}</span>} <span className="muted small">{w.mode === 'auto' ? `${w.counts!.totals[pp.name] ?? 0} reviews` : ''}</span></div>
                  <div className="small">{pp.description}</div>
                  {pp.examples.slice(0, 2).map((e, i) => <blockquote key={i}>{e}</blockquote>)}
                </div>
              ))}
            </div>
          </details>
        </>
      )}
    </WidgetFrame>
  );
}
