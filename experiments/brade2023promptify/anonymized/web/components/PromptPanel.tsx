// Processes 4-7: reference library (r8/r9/r10), description (r11) -> references (r13) -> candidates (r15) -> prompt (r16).
import { useEffect, useState } from 'react';
import type { Store } from '../state';
import { withPrompt } from '../state';
import { runPromptWriting } from '../flows';
import { api } from '../api';
import { Section, Spinner, type Runner } from '../ui';

export function PromptPanel({ store, runner }: { store: Store; runner: Runner }) {
  const { state: s, update } = store;
  const [lib, setLib] = useState<{ rows: Record<string, string>[]; status: string } | null>(null);
  const [showLib, setShowLib] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const [draft, setDraft] = useState(s.prompt);
  useEffect(() => setDraft(s.prompt), [s.prompt]);

  // Process 4 runs on its own: build (or load cached) embeddings of the reference table.
  useEffect(() => {
    api.dataset().then(setLib).catch(() => {});
    api.embedDataset().then(() => setLib((l) => (l ? { ...l, status: 'ready' } : l))).catch(() => setLib((l) => (l ? { ...l, status: 'failed' } : l)));
  }, []);

  const commitDraft = () => { if (draft.trim() && draft !== s.prompt) update((cur) => withPrompt(cur, draft.trim(), 'edited')); };

  return (
    <Section step="2" title="Prompt">
      <div className="muted small">
        Reference library: {lib ? `${lib.rows.length} example prompts` : '…'} ·{' '}
        {lib?.status === 'ready' ? 'embedded ✓' : lib?.status === 'failed' ? 'embedding failed' : <Spinner label=" embedding" />}{' '}
        <button className="link" onClick={() => setShowLib((v) => !v)}>{showLib ? 'hide' : 'view'}</button>
      </div>
      {showLib && lib && (
        <div className="table-wrap">
          <table><thead><tr>{Object.keys(lib.rows[0] ?? {}).map((h) => <th key={h}>{h}</th>)}</tr></thead>
            <tbody>{lib.rows.map((r, i) => <tr key={i}>{Object.values(r).map((v, j) => <td key={j}>{v}</td>)}</tr>)}</tbody></table>
        </div>
      )}
      <label className="field">
        <span>Idea: <b>{s.chosenIdea || <i className="muted">pick one above, or just describe below</i>}</b></span>
        <textarea rows={2} value={s.description} placeholder="Describe what you want (look, mood, details)…"
          onChange={(e) => update(() => ({ description: e.target.value }))} />
      </label>
      <button disabled={runner.busy.prompts || (!s.chosenIdea && !s.description.trim())}
        onClick={() => runner.run('prompts', () => runPromptWriting(store))}>
        {runner.busy.prompts ? <Spinner label=" retrieving & writing" /> : 'Write prompts'}
      </button>

      {s.references.length > 0 && (
        <details className="refs">
          <summary>Similar reference prompts ({s.references.length})</summary>
          {s.references.map((r) => (
            <div key={r.text} className="ref">
              <span className="bar" style={{ width: `${Math.max(0, r.score) * 60}px` }} title={`similarity ${r.score.toFixed(2)}`} />
              <span>{r.text}</span>
            </div>
          ))}
        </details>
      )}
      {s.candidates.length > 0 && (
        <div className="candidates">
          <div className="muted small">Candidate prompts — click to use</div>
          {s.candidates.map((c) => (
            <button key={c} className={`candidate${c === s.prompt ? ' active' : ''}`}
              onClick={() => update((cur) => withPrompt(cur, c, 'chosen candidate'))}>{c}</button>
          ))}
        </div>
      )}
      <label className="field">
        <span>Current prompt {s.promptHistory.length > 0 && <button className="link" onClick={() => setShowHistory((v) => !v)}>history ({s.promptHistory.length})</button>}</span>
        <textarea rows={4} value={draft} placeholder="Image prompt" onChange={(e) => setDraft(e.target.value)} onBlur={commitDraft} />
      </label>
      {showHistory && (
        <ol className="history">
          {s.promptHistory.map((h, i) => (
            <li key={i} className={h.prompt === s.prompt ? 'current' : ''}>
              <span className="tag">{h.source}</span> {h.prompt}{' '}
              {h.prompt !== s.prompt && <button className="link" onClick={() => update((cur) => withPrompt(cur, h.prompt, `reverted to v${i + 1}`))}>use</button>}
            </li>
          ))}
        </ol>
      )}
    </Section>
  );
}
