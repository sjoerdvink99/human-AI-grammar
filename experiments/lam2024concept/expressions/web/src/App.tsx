import { useCallback, useEffect, useState } from 'react';
import { api, type AppState, type Concept, type ConceptDraft } from './api.ts';
import { SetupPanel } from './SetupPanel.tsx';
import { ConceptList } from './ConceptList.tsx';
import { MatrixView, type Normalization } from './MatrixView.tsx';
import { SliceFilterForm } from './SliceFilterForm.tsx';
import { ConceptDetail, SliceDetail } from './DetailViews.tsx';

type Side =
  | { kind: 'none' }
  | { kind: 'concept'; id: string }
  | { kind: 'slice'; id: string }
  | { kind: 'new'; draft: ConceptDraft }
  | { kind: 'proposals'; title: string; proposals: Concept[] };

export function App() {
  const [state, setState] = useState<AppState | null>(null);
  const [error, setError] = useState('');
  const [side, setSide] = useState<Side>({ kind: 'none' });
  const [normalization, setNormalization] = useState<Normalization>('slice');
  const [localBusy, setLocalBusy] = useState(false);
  const onError = useCallback((e: unknown) => setError(e instanceof Error ? e.message : String(e)), []);
  const onState = useCallback((s: AppState) => {
    setState(s);
    setError('');
  }, []);

  useEffect(() => {
    api.state().then(setState, onError);
  }, []);
  // Poll while a model step is running on the server.
  useEffect(() => {
    if (!state?.status.running && !localBusy) return;
    const t = setInterval(() => api.state().then(setState, onError), 1500);
    return () => clearInterval(t);
  }, [state?.status.running, localBusy]);
  // Drop selections that no longer exist.
  useEffect(() => {
    if (!state) return;
    if (side.kind === 'concept' && !state.concepts.some((c) => c.id === side.id)) setSide({ kind: 'none' });
    if (side.kind === 'slice' && !state.slices.some((s) => s.id === side.id)) setSide({ kind: 'none' });
  }, [state]);

  if (!state) return <div className="loading">{error || 'Loading…'}</div>;
  const running = state.status.running || localBusy;

  const newConcept = (draft: ConceptDraft = { name: '', prompt: '' }) => setSide({ kind: 'new', draft });
  // P8: custom_concept -> model_1 evaluate -> translate/assign -> compose (concepts_3, augmented matrix).
  const submitConcept = async (draft: ConceptDraft) => {
    setLocalBusy(true);
    try {
      const { state: s, conceptId } = await api.addConcept(draft);
      onState(s);
      setSide({ kind: 'concept', id: conceptId });
    } catch (e) {
      onError(e);
    } finally {
      setLocalBusy(false);
    }
  };

  return (
    <div className="app">
      <header>
        <h1>System X <span className="muted">concept induction</span></h1>
        <div className={`status ${running ? 'running' : ''}`}>
          {running && <span className="spinner" />}
          <span>{state.status.running ? state.status.step : localBusy ? 'Model working…' : state.status.error ? `Error: ${state.status.error}` : state.status.step === 'idle' ? 'Ready' : state.status.step}</span>
          {state.status.log.length > 0 && (
            <details className="log">
              <summary>log</summary>
              <pre>{state.status.log.join('\n')}</pre>
            </details>
          )}
        </div>
      </header>
      {error && <div className="error" onClick={() => setError('')}>{error} <span className="muted">(click to dismiss)</span></div>}
      <div className="layout">
        <aside className="left">
          <SetupPanel state={state} onState={onState} onError={onError} />
          {state.concepts.length > 0 || state.rounds.length > 0 ? (
            <ConceptList
              state={state}
              onState={onState}
              onError={onError}
              onProposals={(title, proposals) => setSide({ kind: 'proposals', title, proposals })}
              onNewConcept={newConcept}
              onSelect={(id) => setSide({ kind: 'concept', id })}
              selected={side.kind === 'concept' ? side.id : undefined}
            />
          ) : null}
          {state.rounds.length > 0 && (
            <section className="panel small">
              <h2>Induction rounds</h2>
              {state.rounds.map((r) => (
                <p key={r.round}>Round {r.round}: {r.examples} examples → {r.bullets} bullets → {r.clusters} clusters → {r.proposed.length} proposed</p>
              ))}
              {!state.status.running && <p className="muted">{state.inductionExamples.length} document(s) not yet covered by any concept.</p>}
            </section>
          )}
        </aside>

        <main>
          <div className="matrix-toolbar">
            <div className="seg" role="group" aria-label="Normalization">
              <span>Show:</span>
              {(['count', 'slice', 'concept'] as const).map((m) => (
                <button key={m} className={normalization === m ? 'on' : ''} onClick={() => setNormalization(m)}>
                  {m === 'count' ? 'Counts' : m === 'slice' ? '% of slice' : '% of concept'}
                </button>
              ))}
            </div>
            {state.dataset.length > 0 && <SliceFilterForm state={state} onState={onState} onError={onError} />}
          </div>
          <MatrixView
            concepts={state.concepts}
            slices={state.slices}
            prevalence={state.prevalence}
            normalization={normalization}
            selectedConcept={side.kind === 'concept' ? side.id : undefined}
            selectedSlice={side.kind === 'slice' ? side.id : undefined}
            onSelectConcept={(id) => setSide({ kind: 'concept', id })}
            onSelectSlice={(id) => setSide({ kind: 'slice', id })}
            onRemoveSlice={(id) => api.removeSlice(id).then(onState, onError)}
          />
        </main>

        <aside className="right">
          {side.kind === 'none' && <p className="muted">Click a concept (row) or a slice (column) to see details.</p>}
          {side.kind === 'concept' && <ConceptDetail conceptId={side.id} state={state} onError={onError} onNewConcept={newConcept} onBusy={setLocalBusy} />}
          {side.kind === 'slice' && <SliceDetail sliceId={side.id} state={state} onError={onError} />}
          {side.kind === 'new' && <ConceptForm key={JSON.stringify(side.draft)} initial={side.draft} busy={running} onSubmit={submitConcept} onCancel={() => setSide({ kind: 'none' })} />}
          {side.kind === 'proposals' && (
            <div className="detail">
              <h3>Proposals</h3>
              <p className="small muted">{side.title}. Review and add any you want to keep; nothing is added automatically.</p>
              {side.proposals.length === 0 && <p>No proposals returned.</p>}
              {side.proposals.map((p) => (
                <div key={p.id} className="proposal">
                  <strong>{p.name}</strong>
                  <p className="small">{p.prompt}</p>
                  <button disabled={running} onClick={() => newConcept({ name: p.name, prompt: p.prompt, source: p.source, exampleIds: p.exampleIds, sourceBullets: p.sourceBullets })}>Review & add…</button>
                </div>
              ))}
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}

/** P8 human specify custom_concept. */
function ConceptForm({ initial, busy, onSubmit, onCancel }: { initial: ConceptDraft; busy: boolean; onSubmit: (d: ConceptDraft) => void; onCancel: () => void }) {
  const [d, setD] = useState(initial);
  const valid = d.name.trim().length > 0 && d.prompt.trim().length >= 8;
  return (
    <div className="detail">
      <h3>{initial.name ? 'Add concept' : 'New custom concept'}</h3>
      <label>Name<input value={d.name} placeholder="e.g. Shade and heat" onChange={(e) => setD({ ...d, name: e.target.value })} /></label>
      <label>Criterion (yes/no question)
        <textarea rows={3} value={d.prompt} placeholder="Does the text ask for more shade or mention heat?" onChange={(e) => setD({ ...d, prompt: e.target.value })} />
      </label>
      <div className="row">
        <button className="primary" disabled={!valid || busy} onClick={() => onSubmit(d)}>{busy ? 'Scoring…' : 'Score all documents & add'}</button>
        <button onClick={onCancel}>Cancel</button>
      </div>
    </div>
  );
}
