// Learned patterns for the active code:
//   process 2 — prediction_patterns + linear_weights (read-only view)
//   process 3 — pin / remove (curated_prediction_set → retrain)
//   process 4 — candidate_patterns_2 from an evidence span
//   process 5 — soft-match synonym editor (prediction_patterns_2 → revised_matches)
//   process 6 — inspect: filter the data to a pattern's matching_items
import { useEffect, useState } from 'react';
import { api } from './api';
import type { AppState, ItemFilter, Pattern, Span } from './types';
import type { Run } from './App';
import { PatternText } from './PatternText';

export function PatternPanel({ state, run, activeCodeId, setFilter, busy }: {
  state: AppState; run: Run; activeCodeId: string | null; setFilter: (f: ItemFilter | null) => void; busy: boolean;
}) {
  const [soft, setSoft] = useState<{ anchor: string; key: string } | null>(null);
  const [showCandidates, setShowCandidates] = useState(true);
  const code = state.codebook.codes.find((c) => c.id === activeCodeId);
  if (!code) return <aside className="panel right"><h3>Patterns</h3><p className="muted">Create a code to start.</p></aside>;

  const prediction = state.model.prediction[code.id] || [];
  const candidates = state.model.candidates[code.id] || [];
  const weights = state.model.weights[code.id];
  const removed = state.curation.removed.filter((p) => p.codeId === code.id);
  const pinned = new Set(state.curation.pins.filter((p) => p.codeId === code.id).map((p) => p.key));
  const inPrediction = new Set(prediction.map((p) => p.key));
  const ev = state.lastEvidence?.codeId === code.id ? state.lastEvidence : null;
  const lastRound = [...state.model.history].reverse().find((h) => h.perCode[code.id]);
  const maxW = Math.max(0.01, ...Object.values(weights?.w || {}).map(Math.abs));

  const curate = (key: string, op: 'pin' | 'unpin' | 'remove' | 'restore') =>
    run(op === 'pin' ? 'Pinning pattern and retraining' : op === 'remove' ? 'Removing pattern and retraining' : 'Updating pattern set', () => api('/curate', { codeId: code.id, key, op }));

  const inspect = async (key: string) => {
    const out = await run('Matching pattern', () => api<{ matchingItems: { reviewId: string; spans: Span[] }[] }>('/patterns/match', { key }));
    if (out) setFilter({ kind: 'pattern', key, items: out.matchingItems });
  };

  const row = (p: Pattern, where: 'prediction' | 'candidate') => {
    const w = weights?.w[p.key];
    return (
      <li key={p.key} className={`patrow ${p.evidence ? 'from-evidence' : ''}`}>
        <div className="patmain">
          <PatternText pattern={p} onSoftClick={(anchor) => setSoft({ anchor, key: p.key })} />
          {pinned.has(p.key) && <span className="tag pin">pinned</span>}
          {p.evidence && <span className="tag ev" title="Synthesized from a span you highlighted">from your highlight</span>}
        </div>
        <div className="patmeta">
          <span title="labelled items matched: true positives / false positives">✓{p.tp} ✗{p.fp}</span>
          <span title="precision / recall on your annotations">P {(p.precision * 100).toFixed(0)}% · R {(p.recall * 100).toFixed(0)}%</span>
          {where === 'prediction' && w !== undefined && (
            <span className="weight" title={`linear weight ${w.toFixed(2)}`}>
              <span className={`bar ${w < 0 ? 'neg' : ''}`} style={{ width: `${(Math.abs(w) / maxW) * 48}px` }} /> {w.toFixed(2)}
            </span>
          )}
        </div>
        <div className="patactions">
          <button title="Show the items this pattern matches" onClick={() => inspect(p.key)}>Inspect</button>
          {pinned.has(p.key)
            ? <button disabled={busy} onClick={() => curate(p.key, 'unpin')}>Unpin</button>
            : <button disabled={busy} onClick={() => curate(p.key, 'pin')}>{where === 'candidate' ? 'Pin to use' : 'Pin'}</button>}
          {where === 'prediction' && <button disabled={busy} className="danger" onClick={() => curate(p.key, 'remove')}>Remove</button>}
        </div>
      </li>
    );
  };

  const otherCandidates = candidates.filter((c) => !inPrediction.has(c.key) && !removed.some((r) => r.key === c.key));

  return (
    <aside className="panel right">
      <h3><span className="swatch" style={{ background: code.color }} /> Patterns for “{code.name}”</h3>
      {lastRound && (
        <p className="muted small">
          Round {lastRound.round} ({lastRound.trigger}) · {lastRound.perCode[code.id].nPos} positive / {lastRound.perCode[code.id].nNeg} negative examples
          {lastRound.perCode[code.id].trainAccuracy != null && <> · training accuracy {(lastRound.perCode[code.id].trainAccuracy! * 100).toFixed(0)}%</>}
        </p>
      )}
      {ev && (
        <div className="evidence-note">
          Rules re-synthesized from your highlight ({ev.polarity > 0 ? 'reason for' : 'reason against'} this code).
          Highlighted-derived rules are marked below; pin the ones that capture your reasoning, or press “Retrain now”.
        </div>
      )}
      <h4>Prediction patterns <span className="muted">(up to 5, used by the classifier)</span></h4>
      {prediction.length ? <ul className="patterns">{prediction.map((p) => row(p, 'prediction'))}</ul>
        : <p className="muted small">No patterns yet. Annotate a few items with this code and press “Retrain now”.</p>}

      <h4>
        <button className="link" onClick={() => setShowCandidates(!showCandidates)}>{showCandidates ? '▾' : '▸'}</button>{' '}
        Other candidate patterns <span className="muted">({otherCandidates.length})</span>
      </h4>
      {showCandidates && <ul className="patterns candidates">{otherCandidates.map((p) => row(p, 'candidate'))}</ul>}

      {removed.length > 0 && (<>
        <h4>Removed by you</h4>
        <ul className="patterns removed">
          {removed.map((r) => (
            <li key={r.key} className="patrow">
              <code>{r.key}</code> <button disabled={busy} onClick={() => curate(r.key, 'restore')}>Restore</button>
            </li>
          ))}
        </ul>
      </>)}

      <details className="legend">
        <summary>Pattern syntax</summary>
        <ul>
          <li><span className="el el-word">word</span> exact word</li>
          <li><span className="el el-lemma">[wait]</span> any form (waits, waited…)</li>
          <li><span className="el el-soft">(rude)</span> word or synonym — click to edit</li>
          <li><span className="el el-pos">$NOUN</span> part of speech</li>
          <li><span className="el el-ent">#DURATION</span> entity type</li>
          <li><span className="el el-wild">*</span> gap of up to 3 words</li>
        </ul>
      </details>
      {soft && <SoftMatchEditor anchor={soft.anchor} patternKey={soft.key} run={run} setFilter={setFilter} close={() => setSoft(null)} />}
    </aside>
  );
}

function SoftMatchEditor({ anchor, patternKey, run, setFilter, close }: {
  anchor: string; patternKey: string; run: Run; setFilter: (f: ItemFilter | null) => void; close: () => void;
}) {
  const [syns, setSyns] = useState<string[] | null>(null);
  const [wordnet, setWordnet] = useState<string[]>([]);
  const [add, setAdd] = useState('');
  useEffect(() => {
    run('Loading synonyms', () => api<{ synonyms: string[]; wordnet: string[] }>(`/softmatch/${encodeURIComponent(anchor)}`)).then((o) => {
      if (o) { setSyns(o.synonyms); setWordnet(o.wordnet); }
    });
  }, [anchor, run]);

  const save = async (reset = false) => {
    const out = await run('Re-matching with revised synonyms', () =>
      api<{ revisedMatches: { reviewId: string; spans: Span[] }[] }>('/softmatch', { anchor, synonyms: syns, key: patternKey, reset }));
    if (out) { setFilter({ kind: 'softmatch', key: patternKey, items: out.revisedMatches }); close(); }
  };

  return (
    <div className="modal-backdrop" onClick={close}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <h3>Soft match <span className="el el-soft">({anchor})</span></h3>
        <p className="hint">The pattern element matches “{anchor}” and any of these words. Remove words that do not mean the same thing here, or add ones that do. Applies to every pattern using <code>({anchor})</code>.</p>
        {!syns ? <p>Loading…</p> : (
          <div className="synonyms">
            {syns.map((s) => (
              <span key={s} className="syn">{s}<button className="x" onClick={() => setSyns(syns.filter((x) => x !== s))}>×</button></span>
            ))}
            {!syns.length && <span className="muted">Only the word itself.</span>}
          </div>
        )}
        <form onSubmit={(e) => { e.preventDefault(); const w = add.trim().toLowerCase(); if (w && syns && !syns.includes(w)) setSyns([...syns, w]); setAdd(''); }}>
          <input value={add} onChange={(e) => setAdd(e.target.value)} placeholder="Add a word" />
        </form>
        {wordnet.some((w) => !syns?.includes(w)) && (
          <p className="small muted">WordNet also suggests: {wordnet.filter((w) => !syns?.includes(w)).map((w) => (
            <button key={w} className="link" onClick={() => setSyns([...(syns || []), w])}>{w}</button>
          ))}</p>
        )}
        <div className="modal-actions">
          <button onClick={() => save(true)}>Reset to WordNet</button>
          <button onClick={close}>Cancel</button>
          <button className="primary" onClick={() => save(false)}>Apply and show matches</button>
        </div>
      </div>
    </div>
  );
}
