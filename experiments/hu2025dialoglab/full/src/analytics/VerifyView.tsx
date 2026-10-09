// Process 6 (Verify conversation) and process 7 (Query conversation analytics).
import { useMemo, useState } from 'react';
import { api } from '../api';
import type { SavedRun } from '../types';
import { analyzeRun, fmtMs, type RunAnalysis } from './analyze';
import { ComparisonTable, Dashboard } from './Dashboard';

/** Prompt for [model generate]~ analysis_answer, built from selected_runs + metrics + analysis_question. */
export function composeAnalysisPrompt(analyses: RunAnalysis[], question: string): string {
  const parts = analyses.map(({ run, metrics: m }) => {
    const lines = run.transcript
      .filter((e) => e.kind !== 'system' || e.snippetId)
      .slice(0, 160)
      .map((e) => (e.kind === 'system' ? `[${e.text}]` : `[${fmtMs(e.t)}] ${e.speakerName}${e.kind !== 'scripted' ? ` (${e.kind})` : ''}: ${e.text}`));
    const metrics = {
      turns: m.turns,
      duration: fmtMs(m.durationMs),
      participationBalance: +m.participationBalance.toFixed(2),
      meanSentiment: +m.meanSentiment.toFixed(2),
      topicCoherence: +m.topicCoherence.toFixed(2),
      events: m.eventCounts,
      perSpeaker: m.perSpeaker.map((s) => ({ name: s.name, turns: s.turns, words: s.words, share: +s.share.toFixed(2), sentiment: +s.sentiment.toFixed(2) })),
    };
    return `### Run "${run.name}" (mode: ${run.mode}, design "${run.designTitle}" v${run.designVersion})\nMetrics: ${JSON.stringify(metrics)}\nTranscript:\n${lines.join('\n')}`;
  });
  return `${parts.join('\n\n')}\n\n## Designer's question\n${question}`;
}

function AskPanel({ analyses }: { analyses: RunAnalysis[] }) {
  const [question, setQuestion] = useState('');
  const [history, setHistory] = useState<{ q: string; a: string; runs: string }[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const ask = async () => {
    if (!question.trim() || analyses.length === 0) return;
    setBusy(true);
    setError('');
    try {
      const a = await api.model<string>('analysis_answer', composeAnalysisPrompt(analyses, question));
      setHistory((h) => [{ q: question, a, runs: analyses.map((x) => x.run.name).join(', ') }, ...h]);
      setQuestion('');
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };
  const examples = ['Who dominated the conversation and when?', 'Did the interjections change the direction of the discussion?', 'Which segment felt least coherent, and why?'];
  return (
    <div className="panel ask">
      <h3>Ask about the selected conversations</h3>
      <div className="row">
        <input
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && ask()}
          placeholder={analyses.length ? 'e.g. Who dominated the conversation?' : 'Select at least one run first'}
          disabled={busy || analyses.length === 0}
        />
        <button className="primary" onClick={ask} disabled={busy || !question.trim() || analyses.length === 0}>
          {busy ? 'Analyzing…' : 'Ask'}
        </button>
      </div>
      <div className="chips">
        {examples.map((q) => (
          <button key={q} className="chip" onClick={() => setQuestion(q)}>
            {q}
          </button>
        ))}
      </div>
      {error && <div className="error">{error}</div>}
      {history.map((h, i) => (
        <div key={i} className="qa">
          <div className="q">Q: {h.q} <span className="muted">({h.runs})</span></div>
          <div className="a">
            {h.a.split(/(\*\*[^*]+\*\*)/g).map((part, k) => (part.startsWith('**') && part.endsWith('**') ? <b key={k}>{part.slice(2, -2)}</b> : part))}
          </div>
        </div>
      ))}
    </div>
  );
}

export function VerifyView({ runs, onDeleteRun, onRefresh }: { runs: SavedRun[]; onDeleteRun: (id: string) => void; onRefresh: () => void }) {
  const [selected, setSelected] = useState<string[]>([]); // selected_runs
  const [active, setActive] = useState<string | null>(null);
  const analyses = useMemo(() => runs.filter((r) => selected.includes(r.id)).map(analyzeRun), [runs, selected]);
  const shown = analyses.find((a) => a.run.id === active) ?? analyses[0];
  const toggle = (id: string) => setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));
  const sorted = [...runs].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  return (
    <div className="verify">
      <aside className="panel run-list">
        <div className="row spread">
          <h3>Recorded conversations</h3>
          <button onClick={onRefresh}>↻</button>
        </div>
        {sorted.length === 0 && <p className="muted">No runs yet. Preview a conversation in Simulate; runs are saved when they finish or stop.</p>}
        {sorted.map((r) => (
          <label key={r.id} className={`run-item ${selected.includes(r.id) ? 'on' : ''}`}>
            <input type="checkbox" checked={selected.includes(r.id)} onChange={() => toggle(r.id)} />
            <div>
              <div>{r.name}</div>
              <div className="muted small">
                {r.mode} · v{r.designVersion} · {r.transcript.filter((e) => e.kind !== 'system').length} turns · {new Date(r.createdAt).toLocaleString()}
              </div>
            </div>
            <button className="icon" title="Delete run" onClick={(e) => (e.preventDefault(), onDeleteRun(r.id))}>
              ✕
            </button>
          </label>
        ))}
      </aside>
      <section className="verify-main">
        {analyses.length === 0 ? (
          <div className="panel empty">Select one or more recorded conversations to analyze and compare them.</div>
        ) : (
          <>
            {analyses.length > 1 && (
              <div className="panel">
                <h3>Comparison</h3>
                <ComparisonTable analyses={analyses} />
              </div>
            )}
            <AskPanel analyses={analyses} />
            {analyses.length > 1 && (
              <div className="tabs small">
                {analyses.map((a) => (
                  <button key={a.run.id} className={shown?.run.id === a.run.id ? 'on' : ''} onClick={() => setActive(a.run.id)}>
                    {a.run.name}
                  </button>
                ))}
              </div>
            )}
            {shown && <Dashboard a={shown} />}
          </>
        )}
      </section>
    </div>
  );
}
