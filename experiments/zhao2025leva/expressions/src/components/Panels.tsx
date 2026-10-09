import { useRef, useState } from 'react';
import { useStore, type QuestionRound, type Round } from '../state/store';
import { ChartView } from '../views/ChartView';
import { parseCsv } from '../data/load';
import { makeHousingSample } from '../data/sample';
import { fmt } from '../tools/stats';

export function DataPicker() {
  const { data, loadData } = useStore();
  const file = useRef<HTMLInputElement>(null);
  return (
    <div id="cmp-data" className="data-picker">
      <span className="muted">Data:</span> <strong>{data.name}</strong> <span className="muted">({data.rows.length} rows)</span>
      <button onClick={() => file.current?.click()}>Upload CSV</button>
      <button onClick={() => loadData(makeHousingSample())}>Sample</button>
      <input ref={file} type="file" accept=".csv,text/csv" hidden onChange={async (e) => {
        const f = e.target.files?.[0];
        if (!f) return;
        const d = parseCsv(await f.text(), f.name);
        if (!d.columns.length || !d.rows.length) { alert('Could not read any rows from that CSV.'); return; }
        loadData(d);
        e.target.value = '';
      }} />
    </div>
  );
}

export function ModeToggle() {
  const { mode, setMode } = useStore();
  return (
    <div id="cmp-mode" className="segmented" title="What happens when you select data in a chart">
      <span className="muted">On selection:</span>
      <button className={mode === 'insights' ? 'on' : ''} onClick={() => setMode('insights')}>Insights</button>
      <button className={mode === 'questions' ? 'on' : ''} onClick={() => setMode('questions')}>Questions</button>
    </div>
  );
}

export function TaskPanel() {
  const { task, setTask, commitTask } = useStore();
  const [initial, setInitial] = useState(task);
  return (
    <section id="cmp-task" className="panel">
      <h3>Analysis task</h3>
      <textarea rows={3} value={task} onChange={(e) => setTask(e.target.value)}
        onBlur={() => { if (task !== initial) { commitTask(task); setInitial(task); } }}
        placeholder="What do you want to find out?" />
    </section>
  );
}

export function ViewsGrid() {
  const { views, data, selectedRows, selection, select, highlightedRows, highlights, setHighlights } = useStore();
  return (
    <section id="cmp-views" className="views">
      <div className="views-bar">
        <span className="muted">Brush a scatterplot or histogram, or click bars (shift-click adds more). Double-click a bar chart or click empty space to clear.</span>
        {selection && <button onClick={() => select(null)}>Clear selection</button>}
        {highlights.length > 0 && <button className="hl" onClick={() => setHighlights([])}>Clear answer highlights</button>}
      </div>
      <div className="grid">
        {views.map((v) => (
          <div key={v.id} className="view-card">
            <div className="view-title">{v.title} <span className="muted">{v.id}</span></div>
            <ChartView view={v} data={data} selectedRows={selectedRows} selection={selection}
              highlighted={highlightedRows.get(v.id)} locations={highlights} onSelect={select} />
          </div>
        ))}
      </div>
    </section>
  );
}

export function AskPanel() {
  const { qa, ask } = useStore();
  const [q, setQ] = useState('');
  return (
    <section id="cmp-ask" className="panel">
      <h3>Ask the data</h3>
      <form onSubmit={(e) => { e.preventDefault(); if (q.trim()) { ask(q.trim()); setQ(''); } }}>
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="e.g. Which neighborhood has the cheapest price per m²?" />
        <button type="submit" disabled={!q.trim()}>Ask</button>
      </form>
      <div className="qa-list">
        {qa.map((item) => (
          <div key={item.id} className="qa">
            <div className="q">Q: {item.question}</div>
            {item.status === 'running' && <div className="loading">Thinking…</div>}
            {item.status === 'error' && <div className="error">{item.error} <button onClick={() => ask(item.question)}>Retry</button></div>}
            {item.answer && <div className="a">{item.answer}</div>}
            {item.source_locations && item.source_locations.length > 0 && (
              <ul className="sources">
                {item.source_locations.map((l, i) => (
                  <li key={i}><span className="hl-dot" /> {l.viewId} · {l.field} {l.range ? `[${fmt(l.range[0])}, ${fmt(l.range[1])}]` : `{${l.categories?.join(', ')}}`} — {l.note}</li>
                ))}
              </ul>
            )}
          </div>
        ))}
      </div>
    </section>
  );
}

export function HistoryPanel() {
  const { history } = useStore();
  const exportJson = () => {
    const blob = new Blob([JSON.stringify(history.map(({ snapshots: _s, ...h }) => h), null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'history.json';
    a.click();
  };
  return (
    <section id="cmp-history" className="panel history">
      <h3>History <button className="small" onClick={exportJson}>Export JSON</button></h3>
      <ol>
        {[...history].reverse().map((h) => (
          <li key={h.id}><span className={`kind k-${h.kind}`}>{h.kind}</span> {h.summary}</li>
        ))}
      </ol>
    </section>
  );
}

const STAGES_P2 = ['context', 'select', 'execute', 'evaluate', 'done'] as const;
const STAGE_LABEL: Record<string, string> = {
  context: 'Computing selection context', select: 'Model is choosing analysis functions', execute: 'Running analysis functions',
  evaluate: 'Model is assessing insights', types: 'Model is choosing insight types', propose: 'Model is proposing questions',
  choose: 'Pick a question', answer: 'Model is answering', done: 'Done', error: 'Error',
};

function RoundCard({ round, latest }: { round: Round; latest: boolean }) {
  const { chooseQuestion, regenerateQuestions } = useStore();
  const [open, setOpen] = useState(false);
  const ctx = round.selection_context;
  const busy = !['done', 'error', 'choose'].includes(round.stage);
  return (
    <div className={`round ${latest ? 'latest' : 'old'}`}>
      <div className="round-head">
        <span className={`badge ${round.kind}`}>{round.kind === 'insights' ? 'Insights' : 'Questions'}</span>
        <span>{ctx ? `${ctx.description} · ${ctx.count}/${ctx.total} rows` : 'selection'}</span>
      </div>
      <div className={`stage ${round.stage}`}>{busy && <span className="spinner" />} {STAGE_LABEL[round.stage]}{round.error ? `: ${round.error}` : ''}</div>

      {round.kind === 'insights' && (
        <>
          {round.stage !== 'done' && round.stage !== 'error' && (
            <div className="steps">{STAGES_P2.map((s) => <span key={s} className={STAGES_P2.indexOf(s) <= STAGES_P2.indexOf(round.stage as never) ? 'on' : ''}>{s}</span>)}</div>
          )}
          {round.assessed_insights?.map((a) => (
            <div key={a.id} className={`insight v-${a.verdict}`}>
              <div className="score" title="relevance to task (model evaluation)"><div style={{ width: `${a.score * 100}%` }} /><span>{a.score.toFixed(2)}</span></div>
              <div className="statement">{a.statement}</div>
              <div className="explanation"><span className="verdict">{a.verdict}</span> {a.explanation}</div>
              <div className="fn"><code>{a.call.name}({Object.values(a.call.args).join(', ')})</code></div>
            </div>
          ))}
          {!round.assessed_insights && round.computed_insights?.map((c) => <div key={c.id} className="insight pending"><div className="statement">{c.statement}</div></div>)}
        </>
      )}

      {round.kind === 'questions' && <QuestionBody round={round} onChoose={(q) => chooseQuestion(round, q)} onRegenerate={() => regenerateQuestions(round)} />}

      {ctx && (
        <details open={open} onToggle={(e) => setOpen((e.target as HTMLDetailsElement).open)}>
          <summary>Pipeline details</summary>
          <div className="details">
            <h5>Selection context</h5>
            <table><thead><tr><th>field</th><th>sel mean</th><th>rest mean</th><th>sel range</th></tr></thead>
              <tbody>{ctx.numeric.map((n) => <tr key={n.field}><td>{n.field}</td><td>{fmt(n.selMean)}</td><td>{fmt(n.restMean)}</td><td>{fmt(n.selMin)}–{fmt(n.selMax)}</td></tr>)}</tbody></table>
            {round.kind === 'insights' && round.function_calls && (<><h5>Function calls (model select)</h5><ul>{round.function_calls.map((f, i) => <li key={i}><code>{f.name}({JSON.stringify(f.args)})</code> — {f.rationale}</li>)}</ul></>)}
            {round.kind === 'questions' && round.insight_types && (<><h5>Insight types (model select)</h5><ul>{round.insight_types.map((t) => <li key={t.type}><strong>{t.type}</strong> — {t.reason}</li>)}</ul></>)}
          </div>
        </details>
      )}
    </div>
  );
}

function QuestionBody({ round, onChoose, onRegenerate }: { round: QuestionRound; onChoose: (q: string) => void; onRegenerate: () => void }) {
  return (
    <>
      {round.insight_types && <div className="chips">{round.insight_types.map((t) => <span key={t.type} className="chip" title={t.reason}>{t.type}</span>)}</div>}
      {round.proposed_questions && !round.chosen_question && (
        <div className="questions">
          {round.proposed_questions.map((q) => <button key={q} className="question" disabled={round.stage !== 'choose'} onClick={() => onChoose(q)}>{q}</button>)}
          <button className="small" disabled={round.stage !== 'choose'} onClick={onRegenerate}>↻ Propose other questions</button>
        </div>
      )}
      {round.chosen_question && <div className="chosen">Q: {round.chosen_question}</div>}
      {round.stage === 'error' && round.chosen_question && <button className="small" onClick={() => onChoose(round.chosen_question!)}>Retry</button>}
      {round.text_insights?.map((t, i) => (
        <div key={i} className="insight text">
          <div className="statement"><span className="chip">{t.insight_type}</span> <strong>{t.title}</strong></div>
          <div>{t.text}</div>
          <div className="explanation">Evidence: {t.evidence}</div>
        </div>
      ))}
    </>
  );
}

export function InsightPanel() {
  const { rounds, mode } = useStore();
  return (
    <section id="cmp-insights" className="panel insights">
      <h3>Insights</h3>
      {!rounds.length && <p className="muted">Select data in a chart. In <strong>{mode === 'insights' ? 'Insights' : 'Questions'}</strong> mode, {mode === 'insights' ? 'the model chooses analyses, runs them and ranks the results for your task.' : 'the model proposes questions about your selection; pick one to get answers.'}</p>}
      {rounds.map((r, i) => <RoundCard key={r.selection.id} round={r} latest={i === 0} />)}
    </section>
  );
}
