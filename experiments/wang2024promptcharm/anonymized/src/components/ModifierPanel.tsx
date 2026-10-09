import { useEffect, useState } from 'react';
import { api } from '../api';
import { splitKeywords } from '../lib/prompt';
import type { Match, ModifierRow } from '../types';

interface Props {
  modifiers: { table: ModifierRow[]; top: ModifierRow[] } | null; // r10, r11*
  target: string | null; // r12
  setTarget: (t: string | null) => void;
  draft: string;
  onApply: (keyword: string, replace?: string) => void; // tool_1 modify
}

interface Exploration {
  axes: string[];
  selectedVector: number[]; // r13
  similar: Match[]; // r15*
  contrasting: Match[]; // r16*
}

/** Process 2 output (r10 table, r11 chips) and process 3 (explore a keyword, pick a replacement). */
export function ModifierPanel({ modifiers, target, setTarget, draft, onApply }: Props) {
  const [exploration, setExploration] = useState<Exploration | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showTable, setShowTable] = useState(false);

  const inPrompt = !!target && splitKeywords(draft).some((k) => k.toLowerCase() === target.toLowerCase());

  // model_2 translate + tool_1 match, triggered by the human selecting r12.
  useEffect(() => {
    if (!target || !modifiers) return;
    let cancelled = false;
    setExploration(null);
    setError(null);
    setLoading(true);
    api
      .explore(target, modifiers.top.map((m) => m.modifier))
      .then((r) => !cancelled && setExploration(r))
      .catch((e) => !cancelled && setError(e.message))
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
  }, [target, modifiers]);

  if (!modifiers) return <p className="hint">Loading modifiers…</p>;
  const byCategory = new Map<string, ModifierRow[]>();
  for (const m of modifiers.top) byCategory.set(m.category, [...(byCategory.get(m.category) ?? []), m]);

  const pick = (term: string) => onApply(term, inPrompt ? target! : undefined); // r17 -> tool_1 modify

  return (
    <div className="panel">
      {target && (
        <div className="explore">
          <div className="row between">
            <strong>Exploring “{target}”</strong>
            <button className="link" onClick={() => setTarget(null)}>close</button>
          </div>
          {loading && <p className="hint"><span className="spinner" /> Encoding terms (model_2)…</p>}
          {error && <p className="error">{error}</p>}
          {exploration && (
            <>
              <div className="axes">
                {exploration.axes.map((a, i) => (
                  <div key={a} className="axis">
                    <span>{a}</span>
                    <div className="bar"><div style={{ width: `${exploration.selectedVector[i] * 100}%` }} /></div>
                  </div>
                ))}
              </div>
              <p className="hint">{inPrompt ? `Click to replace “${target}” in the prompt.` : 'Click to add to the prompt.'}</p>
              <MatchList title="Similar" items={exploration.similar} onPick={pick} />
              <MatchList title="Contrasting" items={exploration.contrasting} onPick={pick} />
              {!inPrompt && <button onClick={() => onApply(target)}>Add “{target}” itself</button>}
            </>
          )}
        </div>
      )}
      <p className="hint">Popular modifiers from the prompt database. Click one to explore it.</p>
      {[...byCategory.entries()].map(([cat, rows]) => (
        <div key={cat} className="category">
          <h3>{cat}</h3>
          <div className="chips">
            {rows.map((m) => (
              <button key={m.modifier} className={`chip ${m.modifier === target ? 'selected' : ''}`} onClick={() => setTarget(m.modifier)}>
                {m.modifier} <span className="badge">{m.frequency}</span>
              </button>
            ))}
          </div>
        </div>
      ))}
      <button className="link" onClick={() => setShowTable((s) => !s)}>{showTable ? 'Hide' : 'Show'} full modifier table ({modifiers.table.length})</button>
      {showTable && (
        <table>
          <thead><tr><th>modifier</th><th>category</th><th>freq.</th></tr></thead>
          <tbody>
            {modifiers.table.map((r) => (
              <tr key={r.modifier} onClick={() => setTarget(r.modifier)}><td>{r.modifier}</td><td>{r.category}</td><td>{r.frequency}</td></tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}

function MatchList({ title, items, onPick }: { title: string; items: Match[]; onPick: (t: string) => void }) {
  return (
    <div className="matches">
      <h3>{title}</h3>
      {items.map((m) => (
        <button key={m.term} className="match" onClick={() => onPick(m.term)}>
          <span>{m.term}</span>
          <span className="bar small"><span style={{ width: `${Math.max(0, m.score) * 100}%` }} /></span>
        </button>
      ))}
    </div>
  );
}
