// P4 human specify slice_filter -> new slice column (tool_3 select/compose/modify on the server).
import { useState } from 'react';
import { api, type AppState, type SliceFilter } from './api.ts';

export function SliceFilterForm({ state, onState, onError }: { state: AppState; onState: (s: AppState) => void; onError: (e: unknown) => void }) {
  const [kind, setKind] = useState<'meta' | 'text' | 'concept'>('text');
  const metaCols = state.columns.filter((c) => c !== state.settings.textColumn);
  const [column, setColumn] = useState(metaCols[0] ?? '');
  const [value, setValue] = useState('');
  const [contains, setContains] = useState('');
  const [conceptId, setConceptId] = useState('');
  const [matched, setMatched] = useState(true);
  const [label, setLabel] = useState('');
  const values = [...new Set(state.dataset.map((d) => d.meta[column]).filter(Boolean))].sort();

  const submit = () => {
    let f: SliceFilter;
    if (kind === 'meta') f = { kind, column, value: value || values[0] };
    else if (kind === 'text') f = { kind, contains };
    else f = { kind, conceptId: conceptId || state.concepts[0]?.id, matched };
    api.addSlice(f, label).then((s) => {
      onState(s);
      setLabel('');
      setContains('');
    }, onError);
  };

  return (
    <div className="slice-form">
      <strong>Add slice</strong>
      <select value={kind} onChange={(e) => setKind(e.target.value as typeof kind)}>
        <option value="text">Text contains</option>
        <option value="meta">Column equals</option>
        <option value="concept" disabled={!state.concepts.length}>Concept match</option>
      </select>
      {kind === 'text' && <input placeholder="word or phrase" value={contains} onChange={(e) => setContains(e.target.value)} />}
      {kind === 'meta' && (
        <>
          <select value={column} onChange={(e) => { setColumn(e.target.value); setValue(''); }}>
            {metaCols.map((c) => <option key={c}>{c}</option>)}
          </select>
          <select value={value} onChange={(e) => setValue(e.target.value)}>
            {values.slice(0, 200).map((v) => <option key={v}>{v}</option>)}
          </select>
        </>
      )}
      {kind === 'concept' && (
        <>
          <select value={matched ? 'y' : 'n'} onChange={(e) => setMatched(e.target.value === 'y')}>
            <option value="y">matching</option>
            <option value="n">not matching</option>
          </select>
          <select value={conceptId} onChange={(e) => setConceptId(e.target.value)}>
            {state.concepts.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </>
      )}
      <input placeholder="label (optional)" value={label} onChange={(e) => setLabel(e.target.value)} />
      <button disabled={state.status.running} onClick={submit}>Add</button>
    </div>
  );
}
