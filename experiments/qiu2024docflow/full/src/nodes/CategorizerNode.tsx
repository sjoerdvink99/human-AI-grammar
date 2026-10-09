// process 5: category_question + category_settings → answers → memberships → names
// process 6: [human select] chosen_categories → [tool_1 select] category_documents (output port)
import type { NodeProps } from '@xyflow/react';
import { useMemo, useState } from 'react';
import { runCategorizer } from '../actions';
import { DocTable } from '../components/DocTable';
import { NodeShell } from '../components/NodeShell';
import { isStale } from '../pipeline';
import { useStore } from '../store';
import type { CategorizerResult, CategorizerSettings, PNode } from '../types';
import { useIO } from './hooks';

export const CATEGORY_COLORS = ['#4e79a7', '#f28e2b', '#59a14f', '#e15759', '#76b7b2', '#edc948', '#b07aa1', '#ff9da7', '#9c755f', '#bab0ac'];
export const categoryColor = (i: number, name?: string) => (name === '(no answer)' ? '#c8c8c8' : CATEGORY_COLORS[i % CATEGORY_COLORS.length]);

export function CategorizerNode({ id, data }: NodeProps<PNode>) {
  const { g, input, output } = useIO(id);
  const update = useStore((s) => s.updateSettings);
  const s = data.settings as CategorizerSettings;
  const r = data.result as CategorizerResult | undefined;
  const [peek, setPeek] = useState<number | null>(null);
  const inSet = useMemo(() => new Set(input?.ids ?? []), [input]);

  const groups = useMemo(() => {
    if (!r) return [];
    return r.names.map((name, i) => {
      const ids = Object.entries(r.memberships).filter(([d, c]) => c === i && inSet.has(d)).map(([d]) => d);
      return { i, name, ids, examples: [...new Set(ids.map((d) => r.answers[d]).filter(Boolean))].slice(0, 3) };
    });
  }, [r, inSet]);
  const max = Math.max(1, ...groups.map((x) => x.ids.length));
  const toggle = (i: number) => update(id, { chosen: s.chosen.includes(i) ? s.chosen.filter((x) => x !== i) : [...s.chosen, i] });

  return (
    <NodeShell id={id} type="categorizer" label={data.label} run={data.run} input output outputCount={output?.ids.length ?? null}
      width={420} stale={isStale(input, r?.candidateIds)}>
      <form className="nodrag" onSubmit={(e) => { e.preventDefault(); runCategorizer(id).catch(() => {}); }}>
        <label className="field">Categorization question
          <input value={s.question} placeholder="e.g. What is the route of transmission?" onChange={(e) => update(id, { question: e.target.value })} />
        </label>
        <div className="row settings">
          <label>categories
            <select value={s.k ?? ''} onChange={(e) => update(id, { k: e.target.value ? Number(e.target.value) : null })}>
              <option value="">auto</option>
              {Array.from({ length: 12 }, (_, i) => i + 2).map((k) => <option key={k} value={k}>{k}</option>)}
            </select>
          </label>
          <button className="btn" disabled={!input || data.run.status === 'running'}>Categorize {input ? `${input.ids.length} docs` : ''}</button>
        </div>
      </form>
      {r && (
        <>
          <div className="summary">“{r.question}” — {groups.filter((x) => x.ids.length).length} categories. Select categories to pass their documents on{s.chosen.length ? ` (${s.chosen.length} selected)` : ' (none selected = all)'}.</div>
          <div className="categories nodrag nowheel">
            {groups.map((gr) => (
              <div key={gr.i} className={`category ${s.chosen.includes(gr.i) ? 'chosen' : ''}`}>
                <label className="cat-head">
                  <input type="checkbox" checked={s.chosen.includes(gr.i)} onChange={() => toggle(gr.i)} />
                  <span className="swatch" style={{ background: categoryColor(gr.i, gr.name) }} />
                  <span className="cat-name">{gr.name}</span>
                  <span className="cat-bar"><span style={{ width: `${(gr.ids.length / max) * 100}%`, background: categoryColor(gr.i, gr.name) }} /></span>
                  <span className="num">{gr.ids.length}</span>
                  <button type="button" className="link" onClick={(e) => { e.preventDefault(); setPeek(peek === gr.i ? null : gr.i); }}>{peek === gr.i ? 'hide' : 'docs'}</button>
                </label>
                {gr.examples.length > 0 && <div className="examples">{gr.examples.map((a) => <span key={a}>“{a}”</span>)}</div>}
                {peek === gr.i && (
                  <DocTable corpus={g.corpus} ids={gr.ids} maxHeight={180} extra={[{ name: 'answer', value: (d) => r.answers[d] || '—' }]} />
                )}
              </div>
            ))}
          </div>
        </>
      )}
    </NodeShell>
  );
}
