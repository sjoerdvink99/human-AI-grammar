// process 2 (question → retrieval), process 3 (threshold), process 4 (keyword), linked table for process 7.
import type { NodeProps } from '@xyflow/react';
import { useMemo, useState } from 'react';
import { runExplorer } from '../actions';
import { DocTable, type ExtraColumn } from '../components/DocTable';
import { NodeShell } from '../components/NodeShell';
import { ThresholdChart } from '../components/ThresholdChart';
import { applyThreshold, isQuestion, isStale, titleField, upstreamTextFields } from '../pipeline';
import { useStore } from '../store';
import type { ExplorerResult, ExplorerSettings, PNode } from '../types';
import { useIO } from './hooks';

export function ExplorerNode({ id, data }: NodeProps<PNode>) {
  const { g, input, output } = useIO(id);
  const update = useStore((s) => s.updateSettings);
  const s = data.settings as ExplorerSettings;
  const r = data.result as ExplorerResult | undefined;
  const [draft, setDraft] = useState(s.query);
  const corpus = g.corpus;
  const tf = titleField(corpus);
  const byId = useMemo(() => new Map(corpus?.rows.map((x) => [x.__id, x]) ?? []), [corpus]);
  const inSet = useMemo(() => new Set(input?.ids ?? []), [input]);
  const candidates = useMemo(() => (r?.scores ?? []).filter((x) => inSet.has(x.id)), [r, inSet]);
  const running = data.run.status === 'running';
  const textFields = useMemo(() => upstreamTextFields(g, id), [g, id]);

  const submit = () => {
    update(id, { query: draft });
    queueMicrotask(() => runExplorer(id).catch(() => {}));
  };
  const mode = !draft.trim() ? null : isQuestion(draft) ? 'question' : 'keyword';
  const extra: ExtraColumn[] = r?.mode === 'question' ? [{ name: 'relevance', value: (x) => output?.scores?.[x] }] : [];
  const kept = r?.mode === 'question' ? applyThreshold(candidates, s).length : null;

  return (
    <NodeShell id={id} type="explorer" label={data.label} run={data.run} input output outputCount={output?.ids.length ?? null}
      width={440} stale={isStale(input, r?.candidateIds)}>
      <form className="query nodrag" onSubmit={(e) => { e.preventDefault(); submit(); }}>
        <input
          value={draft}
          placeholder="Ask a question ending with ? — or type text for a keyword search"
          onChange={(e) => setDraft(e.target.value)}
          disabled={!input}
        />
        <button className="btn" disabled={!input || running}>{mode === 'keyword' ? 'Search' : 'Retrieve'}</button>
      </form>
      <div className="mode-hint">
        {mode === 'question' && <span className="pill q">question → semantic retrieval (model_1)</span>}
        {mode === 'keyword' && <span className="pill k">no “?” → lexical search</span>}
        {!input && <span className="muted">connect embedded documents (Encoder, Categorizer, Mapper or Explorer)</span>}
      </div>
      <div className="row nodrag settings">
        <label>threshold <input type="number" step={0.01} min={-1} max={1} value={s.threshold}
          onChange={(e) => update(id, { threshold: Number(e.target.value) })} /></label>
        <label>max results <input type="number" step={10} min={1} value={s.maxResults}
          onChange={(e) => update(id, { maxResults: Math.max(1, Number(e.target.value)) })} /></label>
        {r?.mode === 'question' && (
          <button type="button" className="btn secondary small" onClick={() => update(id, { showChart: !s.showChart })}>
            {s.showChart ? 'Hide' : 'Show'} threshold chart
          </button>
        )}
      </div>
      {r?.mode === 'question' && r.questionConcepts?.length ? (
        <div className="concepts" title="concepts the question encoder produced">
          {r.questionConcepts.slice(0, 10).map((c) => <span key={c} className="chip small">{c}</span>)}
        </div>
      ) : null}
      {r?.mode === 'question' && s.showChart && (
        <ThresholdChart scores={candidates} threshold={s.threshold}
          onChange={(t) => update(id, { threshold: t })} titleOf={(x) => byId.get(x)?.[tf] ?? x} />
      )}
      <div className="summary">
        {!r && input && <>Showing all {input.ids.length} input documents</>}
        {r?.mode === 'question' && <>“{r.query}” — {kept} of {candidates.length} documents above {s.threshold.toFixed(3)}</>}
        {r?.mode === 'keyword' && <>“{r.query}” — {output?.ids.length} documents contain the text</>}
      </div>
      <DocTable corpus={corpus} ids={output?.ids ?? []} extra={extra} bodyFields={textFields}
        highlight={r?.mode === 'keyword' ? r.query : undefined} />
    </NodeShell>
  );
}
