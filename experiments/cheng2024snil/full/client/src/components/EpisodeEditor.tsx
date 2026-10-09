// Episode editor: process 5 (revise description) and process 6 (customize chart).
import { useState } from 'react';
import { CHART_TYPES, FACT_TYPES, MEASURES, MEASURE_LABELS, type ChartSettings, type StoryState } from '../../../shared/types.ts';
import { api } from '../api.ts';

const CHART_LABEL: Record<string, string> = { bar: 'Bar', line: 'Line', pie: 'Pie', number: 'Number', stacked_bar: 'Stacked' };

export default function EpisodeEditor({ story, episodeId, onChange }: { story: StoryState; episodeId: string; onChange: (s: StoryState) => void }) {
  const ep = story.news.episodes[episodeId];
  const [description, setDescription] = useState(ep.description);
  const [busy, setBusy] = useState<'' | 'description' | 'chart'>('');
  const [error, setError] = useState('');
  const [showTable, setShowTable] = useState(false);
  const [showEvents, setShowEvents] = useState(false);
  const chart_settings: ChartSettings = { chartType: ep.chart_table.chartType, factType: ep.data_fact.type, measure: ep.data_fact.measure, subjects: ep.data_fact.subjects, scope: ep.data_fact.scope };

  // Process 5 — [human modify] description -> tool_5 extract/execute/translate -> [model_3 generate]~ -> [tool_5 compose]
  const reviseDescription = async (text: string) => {
    setBusy('description'); setError('');
    try { onChange(await api.description(story.news.storyId, episodeId, text)); }
    catch (e) { setError((e as Error).message); setBusy(''); }
  };
  // Process 6 — [human modify] chart settings -> tool_5 execute/translate/compose
  const customize = async (patch: Partial<ChartSettings>) => {
    setBusy('chart'); setError('');
    try { onChange(await api.chart(story.news.storyId, episodeId, { ...chart_settings, ...patch })); }
    catch (e) { setError((e as Error).message); setBusy(''); }
  };
  const toggleSubject = (id: string) => {
    const has = chart_settings.subjects.includes(id);
    const subjects = has ? chart_settings.subjects.filter((s) => s !== id) : [...chart_settings.subjects, id];
    if (subjects.length) customize({ subjects });
  };
  const dirty = description.trim() !== ep.description.trim();
  const index = story.news.order.indexOf(episodeId);

  return (
    <div className="editor">
      <section className="panel">
        <div className="muted small">Episode {index >= 0 ? index + 1 : '(removed)'} · {ep.outline.role} · {ep.outline.span}</div>
        <h3 className="ep-title">{ep.title}</h3>
        <label className="lbl">Description</label>
        <textarea rows={5} value={description} onChange={(e) => setDescription(e.target.value)} disabled={!!busy} />
        <p className="muted small">Name players or teams and a statistic (points, rebounds, assists, threes, steals, blocks, turnovers, free throws, lead). Words like “most”, “share”, “vs” or “run” change the data fact.</p>
        <div className="row">
          <button className="primary" disabled={!dirty || !!busy || !description.trim()} onClick={() => reviseDescription(description)}>{busy === 'description' ? 'Updating facts, chart and text…' : 'Apply description'}</button>
          {dirty && <button disabled={!!busy} onClick={() => setDescription(ep.description)}>Reset</button>}
          {!dirty && <button disabled={!!busy} title="Ask the language model for a new version of this episode's text" onClick={() => reviseDescription(ep.description)}>{busy === 'description' ? 'Regenerating…' : '↻ Regenerate text'}</button>}
        </div>
      </section>

      <section className={`panel ${busy === 'chart' ? 'busy' : ''}`}>
        <h3>Chart</h3>
        <div className="seg">
          {CHART_TYPES.map((c) => <button key={c} className={c === chart_settings.chartType ? 'on' : ''} disabled={!!busy} onClick={() => customize({ chartType: c })}>{CHART_LABEL[c]}</button>)}
        </div>
        <div className="grid2">
          <label className="lbl">Data fact
            <select value={chart_settings.factType} disabled={!!busy} onChange={(e) => customize({ factType: e.target.value as ChartSettings['factType'] })}>
              {FACT_TYPES.map((f) => <option key={f} value={f}>{f}</option>)}
            </select>
          </label>
          <label className="lbl">Measure
            <select value={chart_settings.measure} disabled={!!busy} onChange={(e) => customize({ measure: e.target.value as ChartSettings['measure'] })}>
              {MEASURES.map((m) => <option key={m} value={m}>{MEASURE_LABELS[m]}</option>)}
            </select>
          </label>
          <label className="lbl">Scope
            <select value={chart_settings.scope} disabled={!!busy} onChange={(e) => customize({ scope: e.target.value as ChartSettings['scope'] })}>
              <option value="episode">this episode</option>
              <option value="game">full game</option>
            </select>
          </label>
        </div>
        <label className="lbl">Subjects</label>
        <div className="subjects">
          {story.selected_stats.map((s) => (
            <label key={s.id} className={`subj ${chart_settings.subjects.includes(s.id) ? 'on' : ''}`}>
              <input type="checkbox" checked={chart_settings.subjects.includes(s.id)} disabled={!!busy} onChange={() => toggleSubject(s.id)} />
              {s.kind === 'team' ? `🏀 ${s.name}` : s.name}
            </label>
          ))}
        </div>
        <div className="chart-preview" dangerouslySetInnerHTML={{ __html: ep.chart }} />
        <p className="fact small">📊 {ep.data_fact.caption}</p>
        <button className="link small" onClick={() => setShowTable(!showTable)}>{showTable ? 'Hide' : 'Show'} chart data</button>
        {showTable && (
          <table className="box">
            <thead><tr>{ep.chart_table.columns.map((c) => <th key={c}>{c}</th>)}</tr></thead>
            <tbody>{ep.chart_table.rows.map((r, i) => <tr key={i}>{r.map((v, j) => <td key={j}>{v}</td>)}</tr>)}</tbody>
          </table>
        )}
      </section>

      <section className="panel">
        <h3>Evidence <button className="link small" onClick={() => setShowEvents(!showEvents)}>{showEvents ? 'hide' : `show ${ep.event_sequence.length} events`}</button></h3>
        {showEvents && (
          <table className="box events">
            <tbody>{ep.event_sequence.filter((e) => e.type !== 'period_start').map((e) => <tr key={e.id}><td className="muted">Q{e.period} {e.clock}</td><td>{e.description}</td><td className="muted">{e.scoreAway}-{e.scoreHome}</td></tr>)}</tbody>
          </table>
        )}
      </section>
      {error && <p className="error small">{error}</p>}
    </div>
  );
}
