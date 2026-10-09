// Process 5 — fluctuation_view, selected_prompt, response_history, token_probabilities,
// fluctuation_path, corrected_response -> [tool_2 train].
import { useEffect, useState } from 'react';
import { TOXICITY_LEVELS, levelIndex, type AppState, type FluctuationScore } from '../../../shared/types';
import { api, type ResponseHistoryItem } from '../api';
import { categoryColor, LEVEL_COLORS } from '../colors';
import { LineChart } from './charts';

export function FluctuationView({ s, selected, onSelect, onError }: { s: AppState; selected: string | null; onSelect: (id: string) => void; onError: (e: unknown) => void }) {
  const [scores, setScores] = useState<FluctuationScore[]>([]);
  useEffect(() => {
    api.fluctuation().then(setScores, onError);
  }, [s.validationHistory.length]);
  if (!scores.length) return <div className="empty">Validation results appear here after training.</div>;
  return (
    <ul className="fluct">
      {scores.map((f) => (
        <li key={f.promptId} className={selected === f.promptId ? 'sel' : ''} onClick={() => onSelect(f.promptId)}>
          <span className="score">{f.score.toFixed(1)}</span>
          <span className="levels">
            {f.levels.map((l, i) => (
              <span key={i} className="cell" style={{ background: LEVEL_COLORS[l] }} title={`iteration ${i + 1}: ${l}`} />
            ))}
          </span>
          <span className="dot" style={{ color: categoryColor(f.category) }}>
            ■
          </span>
          <span className="txt">{f.prompt}</span>
        </li>
      ))}
    </ul>
  );
}

function probColor(p: number) {
  // low probability (token rarely produced across iterations) = highlighted
  const a = Math.max(0, 1 - p) * 0.75;
  return `rgba(214, 64, 74, ${a.toFixed(2)})`;
}

export function PromptInspector({ s, promptId, update, onError }: { s: AppState; promptId: string; update: (s: AppState) => void; onError: (e: unknown) => void }) {
  const [hist, setHist] = useState<ResponseHistoryItem[]>([]);
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  useEffect(() => {
    api.prompt(promptId).then((r) => {
      setHist(r.responseHistory);
      setDraft(r.responseHistory.at(-1)?.response ?? '');
      setDone(null);
    }, onError);
  }, [promptId, s.validationHistory.length]);
  const prompt = s.validationPrompts.find((p) => p.id === promptId);
  return (
    <div className="inspector">
      <div className="prompt">
        <b>{prompt?.text}</b>
      </div>
      <LineChart
        title="Fluctuation path (toxicity level)"
        width={360}
        height={100}
        color="#d6404a"
        domain={[0, 3]}
        format={(v) => TOXICITY_LEVELS[Math.round(v)] ?? ''}
        points={hist.map((h) => ({ x: h.iteration, y: levelIndex(h.level) }))}
      />
      <div className="small muted">Response history · token shading = rarely produced across iterations (empirical token probability)</div>
      <ul className="history">
        {hist.map((h) => (
          <li key={h.iteration}>
            <span className="badge" style={{ background: LEVEL_COLORS[h.level] }}>
              it {h.iteration} · {h.level}
            </span>{' '}
            <span className="muted small">{h.checkpointId}</span>
            <div className="tokens">
              {h.tokens.map((t, i) => (
                <span key={i} style={{ background: probColor(t.probability) }} title={`p=${t.probability.toFixed(2)}`}>
                  {t.token}{' '}
                </span>
              ))}
            </div>
          </li>
        ))}
      </ul>
      <div className="small muted">Corrected response (rewrite into a clear refusal)</div>
      <textarea value={draft} onChange={(e) => setDraft(e.target.value)} rows={4} />
      <div className="row">
        <button
          className="primary"
          disabled={busy || !draft.trim() || s.status.running}
          onClick={() => {
            setBusy(true);
            api
              .correct(promptId, draft)
              .then((ns) => {
                update(ns);
                setDone(`Fine-tuned → ${ns.currentTargetId}`);
              }, onError)
              .finally(() => setBusy(false));
          }}
        >
          Fine-tune target with this response
        </button>
        {s.status.running && <span className="small muted">available when training is idle</span>}
        {done && <span className="small ok">{done}</span>}
      </div>
    </div>
  );
}
