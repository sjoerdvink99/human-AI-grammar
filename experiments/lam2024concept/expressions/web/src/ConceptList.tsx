// Concept collection with merge (P10) / split (P11) selection, threshold (P12) and custom concept entry (P8).
import { useEffect, useState } from 'react';
import { api, type AppState, type Concept, type ConceptDraft } from './api.ts';

export function ConceptList(props: {
  state: AppState;
  onState: (s: AppState) => void;
  onError: (e: unknown) => void;
  onProposals: (title: string, proposals: Concept[]) => void;
  onNewConcept: (draft?: ConceptDraft) => void;
  onSelect: (id: string) => void;
  selected?: string;
}) {
  const { state } = props;
  const [checked, setChecked] = useState<string[]>([]);
  const [busy, setBusy] = useState<'' | 'merge' | 'split'>('');
  const [threshold, setThreshold] = useState(state.settings.threshold);
  useEffect(() => setThreshold(state.settings.threshold), [state.settings.threshold]);
  useEffect(() => setChecked((c) => c.filter((id) => state.concepts.some((x) => x.id === id))), [state.concepts]);
  const running = state.status.running || !!busy;

  const toggle = (id: string) => setChecked((c) => (c.includes(id) ? c.filter((x) => x !== id) : [...c, id]));

  const merge = async () => {
    setBusy('merge');
    try {
      const { merged } = await api.merge(checked);
      props.onProposals(`Merged concept from: ${state.concepts.filter((c) => checked.includes(c.id)).map((c) => c.name).join(', ')}`, [merged]);
    } catch (e) {
      props.onError(e);
    } finally {
      setBusy('');
    }
  };
  const split = async () => {
    setBusy('split');
    try {
      const { subconcepts } = await api.split(checked[0]);
      props.onProposals(`Subconcepts of: ${state.concepts.find((c) => c.id === checked[0])?.name}`, subconcepts);
    } catch (e) {
      props.onError(e);
    } finally {
      setBusy('');
    }
  };

  return (
    <section className="panel">
      <h2>2 · Concepts ({state.concepts.length})</h2>
      <ul className="concepts">
        {state.concepts.map((c) => (
          <li key={c.id} className={props.selected === c.id ? 'sel' : ''}>
            <input type="checkbox" checked={checked.includes(c.id)} onChange={() => toggle(c.id)} aria-label={`select ${c.name}`} />
            <button className="link" onClick={() => props.onSelect(c.id)} title={c.prompt}>{c.name}</button>
            {c.source !== 'induced' ? <span className="tag">{c.source}</span> : <span className="muted small">r{c.round}</span>}
          </li>
        ))}
      </ul>
      <div className="row">
        <button disabled={running || checked.length < 2} onClick={merge}>{busy === 'merge' ? 'Merging…' : `Merge (${checked.length})`}</button>
        <button disabled={running || checked.length !== 1} onClick={split}>{busy === 'split' ? 'Splitting…' : 'Split'}</button>
        <button disabled={running || !state.dataset.length} onClick={() => props.onNewConcept()}>+ Custom concept</button>
      </div>
      <label className="threshold">
        Match threshold: <strong>{threshold.toFixed(2)}</strong>
        <input type="range" min={0} max={1} step={0.25} value={threshold} disabled={state.status.running}
          onChange={(e) => setThreshold(+e.target.value)}
          onMouseUp={() => threshold !== state.settings.threshold && api.settings({ threshold }).then(props.onState, props.onError)}
          onKeyUp={() => threshold !== state.settings.threshold && api.settings({ threshold }).then(props.onState, props.onError)} />
        <span className="muted small">A=1 · B=.75 · C=.5 · D=.25 · E=0</span>
      </label>
    </section>
  );
}
