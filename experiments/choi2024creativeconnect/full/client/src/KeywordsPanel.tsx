// Process 2 (recommend related keywords) and process 3 (add keywords manually).
import { useState } from 'react';
import { recommendKeywords } from './api.ts';
import { imageItems, keywordItems, type Action, type BoardState } from './state.ts';

export function KeywordsPanel({ state, dispatch }: { state: BoardState; dispatch: (a: Action) => void }) {
  const all = keywordItems(state);
  const selected = all.filter((k) => state.selection.includes(k.id));
  const basis = selected.length ? selected : all;

  const [recs, setRecs] = useState<string[]>([]);
  const [chosen, setChosen] = useState<string[]>([]);
  const [basisIds, setBasisIds] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string>();

  // model_2 expand~
  const suggest = async () => {
    setLoading(true);
    setError(undefined);
    try {
      const out = await recommendKeywords(basis.map((k) => k.text), all.map((k) => k.text));
      setRecs(out);
      setChosen([]);
      setBasisIds(basis.map((k) => k.id));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  };

  const refs = imageItems(state);
  const [manual, setManual] = useState('');
  const [manualRef, setManualRef] = useState('');

  return (
    <div className="panel-body">
      <h3>Recommend related keywords</h3>
      <p className="hint">
        Based on {selected.length ? <b>{selected.length} selected</b> : <b>all {all.length}</b>} keyword{basis.length === 1 ? '' : 's'} on the
        board. Click notes on the board to choose a subset.
      </p>
      <button className="primary" disabled={!basis.length || loading} onClick={suggest}>
        {loading ? <><span className="spinner" /> Suggesting…</> : recs.length ? 'Suggest again' : 'Suggest keywords'}
      </button>
      {error && <div className="error">{error}</div>}
      {recs.length > 0 && (
        <div className="card">
          <div className="row-between">
            <span className="label">Choose recommendations to add</span>
            <button onClick={() => setChosen(chosen.length === recs.length ? [] : recs)}>{chosen.length === recs.length ? 'None' : 'All'}</button>
          </div>
          <div className="chips">
            {recs.map((k) => (
              <button
                key={k}
                className={`chip chip-rec ${chosen.includes(k) ? 'on' : ''}`}
                onClick={() => setChosen(chosen.includes(k) ? chosen.filter((x) => x !== k) : [...chosen, k])}
              >
                {k}
              </button>
            ))}
          </div>
          <div className="row-end">
            <button
              className="primary"
              disabled={!chosen.length}
              onClick={() => {
                dispatch({ type: 'composeKeywords', texts: chosen, source: 'recommended', anchorIds: basisIds });
                setRecs(recs.filter((r) => !chosen.includes(r)));
                setChosen([]);
              }}
            >
              Add to mood board ({chosen.length})
            </button>
          </div>
        </div>
      )}

      <h3>Add a keyword manually</h3>
      <form
        className="manual-form"
        onSubmit={(e) => {
          e.preventDefault();
          if (!manual.trim()) return;
          dispatch({ type: 'composeKeywords', texts: [manual], source: 'manual', refId: manualRef || undefined });
          setManual('');
        }}
      >
        <input value={manual} onChange={(e) => setManual(e.target.value)} placeholder="e.g. nostalgia" maxLength={40} />
        <select value={manualRef} onChange={(e) => setManualRef(e.target.value)} title="Reference the note belongs to">
          <option value="">(no reference)</option>
          {refs.map((r) => (
            <option key={r.id} value={r.reference.id}>
              {r.reference.name}
            </option>
          ))}
        </select>
        <button type="submit" className="primary" disabled={!manual.trim()}>
          Add
        </button>
      </form>
      <p className="hint">You can also use “+ Note” on a reference image on the board.</p>
    </div>
  );
}
