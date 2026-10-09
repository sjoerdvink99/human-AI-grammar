// P6 concept_detail_view, P7 slice_detail_view, P9 edited_concept_view, and shared pieces.
import { useEffect, useState } from 'react';
import { api, type AppState, type ConceptDetailData, type ConceptDraft, type PrevalenceCell, type SliceDetailData } from './api.ts';

/** Text with the supporting highlight marked. */
export function Highlighted({ text, highlight }: { text: string; highlight?: string }) {
  if (!highlight) return <>{text}</>;
  const i = text.toLowerCase().indexOf(highlight.toLowerCase());
  if (i < 0) return <>{text}</>;
  return (
    <>
      {text.slice(0, i)}
      <mark>{text.slice(i, i + highlight.length)}</mark>
      {text.slice(i + highlight.length)}
    </>
  );
}

function PrevalenceBars({ cells, labels, by }: { cells: PrevalenceCell[]; labels: Map<string, string>; by: 'slice' | 'concept' }) {
  return (
    <table className="bars">
      <tbody>
        {cells.map((c) => {
          const pct = c.sliceSize ? c.count / c.sliceSize : 0;
          const key = by === 'slice' ? c.sliceId : c.conceptId;
          return (
            <tr key={key}>
              <td className="bar-label">{labels.get(key) ?? key}</td>
              <td className="bar-cell"><div className="bar" style={{ width: `${pct * 100}%` }} /></td>
              <td className="small">{c.count}/{c.sliceSize} ({Math.round(pct * 100)}%)</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

function ExampleTable({ rows, showAll }: { rows: ConceptDetailData['matchingExamples']; showAll: boolean }) {
  const shown = showAll ? rows : rows.filter((r) => r.matched);
  if (!shown.length) return <p className="muted">No matching documents at this threshold.</p>;
  return (
    <table className="examples">
      <thead><tr><th>Doc</th><th>Score</th><th>Text</th><th>Rationale</th></tr></thead>
      <tbody>
        {shown.map((r) => (
          <tr key={r.docId} className={r.matched ? 'match' : 'nomatch'}>
            <td>{r.docId}</td>
            <td><span className={`score s${r.answer}`}>{r.answer} · {r.score}</span></td>
            <td><Highlighted text={r.text} highlight={r.highlight} /></td>
            <td className="small">{r.rationale}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export function ConceptDetail(props: {
  conceptId: string;
  state: AppState;
  onError: (e: unknown) => void;
  onNewConcept: (d: ConceptDraft) => void;
  onBusy: (b: boolean) => void;
}) {
  const { state } = props;
  const [data, setData] = useState<ConceptDetailData | null>(null);
  const [showAll, setShowAll] = useState(false);
  const [tab, setTab] = useState<'detail' | 'edit'>('detail');
  const [draft, setDraft] = useState<ConceptDraft | null>(null);
  const [editResult, setEditResult] = useState<{ edited: ConceptDetailData; original: ConceptDetailData } | null>(null);
  const [testing, setTesting] = useState(false);
  const sliceLabels = new Map(state.slices.map((s) => [s.id, s.label]));

  // P6 tool_3 extract (re-run when the concept, threshold or slices change).
  useEffect(() => {
    api.concept(props.conceptId).then(setData, props.onError);
  }, [props.conceptId, state.prevalence]);
  useEffect(() => {
    setTab('detail');
    setEditResult(null);
    setDraft(null);
  }, [props.conceptId]);

  if (!data) return <p className="muted">Loading…</p>;
  const c = data.concept;

  // P9 tool_3 extract: editable_concept_1 from the selected concept.
  const startEdit = () => {
    setDraft({ name: c.name, prompt: c.prompt });
    setEditResult(null);
    setTab('edit');
  };
  // P9 model_1 evaluate -> tool_1 translate/assign -> tool_3 compose.
  const testEdit = async () => {
    if (!draft) return;
    setTesting(true);
    props.onBusy(true);
    try {
      setEditResult(await api.testEdit(c.id, draft));
    } catch (e) {
      props.onError(e);
    } finally {
      setTesting(false);
      props.onBusy(false);
    }
  };

  return (
    <div className="detail">
      <h3>{c.name} {c.source !== 'induced' && <span className="tag">{c.source}</span>}</h3>
      <div className="tabs">
        <button className={tab === 'detail' ? 'on' : ''} onClick={() => setTab('detail')}>Details</button>
        <button className={tab === 'edit' ? 'on' : ''} onClick={startEdit} disabled={state.status.running}>Edit & re-test</button>
      </div>

      {tab === 'detail' && (
        <>
          <p className="criterion"><strong>Criterion:</strong> {c.prompt}</p>
          <h4>Prevalence by slice</h4>
          <PrevalenceBars cells={data.prevalence} labels={sliceLabels} by="slice" />
          <h4>Provenance</h4>
          <p className="small muted">Source: {c.source}{c.round ? `, induction round ${c.round}` : ''}</p>
          {data.provenance.sourceBullets.length > 0 && (
            <details>
              <summary>Cluster bullets it was synthesized from ({data.provenance.sourceBullets.length})</summary>
              <ul className="small">{data.provenance.sourceBullets.map((b, i) => <li key={i}>{b}</li>)}</ul>
            </details>
          )}
          {data.provenance.examples.length > 0 && (
            <details open>
              <summary>Representative examples</summary>
              {data.provenance.examples.map((e) => (
                <blockquote key={e.id}>
                  <span className="muted small">#{e.id}</span> {e.text}
                  {e.quotes.length > 0 && <div className="small muted">Quotes: {e.quotes.map((q) => `“${q}”`).join(' · ')}</div>}
                </blockquote>
              ))}
            </details>
          )}
          <h4>
            Documents ({data.matchingExamples.filter((r) => r.matched).length} match)
            <label className="inline small"><input type="checkbox" checked={showAll} onChange={(e) => setShowAll(e.target.checked)} /> show non-matching</label>
          </h4>
          <ExampleTable rows={data.matchingExamples} showAll={showAll} />
        </>
      )}

      {tab === 'edit' && draft && (
        <>
          <label>Name<input value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} /></label>
          <label>Criterion<textarea rows={3} value={draft.prompt} onChange={(e) => setDraft({ ...draft, prompt: e.target.value })} /></label>
          <div className="row">
            <button className="primary" disabled={testing || state.status.running} onClick={testEdit}>{testing ? 'Scoring all documents…' : 'Re-score with edit'}</button>
          </div>
          {editResult && <EditedConceptView result={editResult} sliceLabels={sliceLabels} onAdd={() => props.onNewConcept({ ...draft, source: 'edited', exampleIds: c.exampleIds, sourceBullets: c.sourceBullets })} />}
        </>
      )}
    </div>
  );
}

/** P9 edited_concept_view: the edited concept's results, beside the original's. */
function EditedConceptView({ result, sliceLabels, onAdd }: { result: { edited: ConceptDetailData; original: ConceptDetailData }; sliceLabels: Map<string, string>; onAdd: () => void }) {
  const { edited, original } = result;
  const origMatch = new Map(original.matchingExamples.map((r) => [r.docId, r.matched]));
  const changed = edited.matchingExamples.filter((r) => origMatch.get(r.docId) !== r.matched);
  const n = (d: ConceptDetailData) => d.matchingExamples.filter((r) => r.matched).length;
  return (
    <div className="edited">
      <h4>Edited version (draft, v{edited.concept.version})</h4>
      <p>Matches: <strong>{n(edited)}</strong> (original: {n(original)}) · {changed.length} document(s) changed</p>
      <PrevalenceBars cells={edited.prevalence} labels={sliceLabels} by="slice" />
      {changed.length > 0 && (
        <>
          <h4>Documents whose match changed</h4>
          <ExampleTable rows={changed} showAll />
        </>
      )}
      <details>
        <summary>All matches of the edited version</summary>
        <ExampleTable rows={edited.matchingExamples} showAll={false} />
      </details>
      <p className="small muted">The original concept is unchanged. To keep this version, add it as a custom concept.</p>
      <button onClick={onAdd}>Add edited version as custom concept…</button>
    </div>
  );
}

export function SliceDetail({ sliceId, state, onError }: { sliceId: string; state: AppState; onError: (e: unknown) => void }) {
  const [data, setData] = useState<SliceDetailData | null>(null);
  const [conceptFilter, setConceptFilter] = useState('');
  useEffect(() => {
    api.slice(sliceId).then(setData, onError);
  }, [sliceId, state.prevalence]);
  if (!data) return <p className="muted">Loading…</p>;
  const names = new Map(state.concepts.map((c) => [c.id, c.name]));
  const th = state.settings.threshold;
  const rows = conceptFilter ? data.examples.filter((d) => (d.scores[conceptFilter] ?? 0) >= th) : data.examples;
  return (
    <div className="detail">
      <h3>Slice: {data.slice.label}</h3>
      <p className="small muted">{data.slice.description} · {data.examples.length} documents</p>
      <h4>Concept prevalence in this slice</h4>
      <PrevalenceBars cells={data.prevalence} labels={names} by="concept" />
      <h4>
        Documents
        <select className="small" value={conceptFilter} onChange={(e) => setConceptFilter(e.target.value)}>
          <option value="">all</option>
          {state.concepts.map((c) => <option key={c.id} value={c.id}>matching {c.name}</option>)}
        </select>
      </h4>
      <table className="examples">
        <thead><tr><th>Doc</th><th>Text</th><th>Concepts matched</th></tr></thead>
        <tbody>
          {rows.map((d) => (
            <tr key={d.id}>
              <td>{d.id}</td>
              <td>{d.text}</td>
              <td className="small">
                {state.concepts.filter((c) => (d.scores[c.id] ?? 0) >= th).map((c) => <span key={c.id} className="chip">{c.name}</span>)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
