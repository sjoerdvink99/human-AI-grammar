// Process 6: human specify r28 + r29 → [tool_1 translate] r30 → [tool_4 execute] r7, r26 → [tool_5 translate] r31*
// Process 7: [tool_2 match] r32* → human select r33 → [tool_4 execute] r7 → r24 (main view)
import { current, useApp } from '../store';
import { AGGREGATES, CHANNELS, MARKS, type EditOp, type Mark } from '../types';
import { isComplete } from '../tools/tool1_spec';
import { chartToVl, typedEncodings } from '../tools/tool4_vegalite';
import { VegaChart, compositionSpec } from '../tools/tool5_render';
import { Code } from './Code';

const OPS: { op: EditOp; label: string }[] = [
  { op: 'add_field', label: 'Add field' },
  { op: 'remove_field', label: 'Remove field' },
  { op: 'set_channel', label: 'Move field to channel' },
  { op: 'set_aggregate', label: 'Set aggregate' },
  { op: 'toggle_bin', label: 'Toggle bin' },
  { op: 'set_mark', label: 'Change mark' },
  { op: 'swap_xy', label: 'Swap x and y' },
];

export function EditPanel() {
  const s = useApp();
  const { r3_schema, r7_query, r28_edit: ed, r29_scope: scope, r26_composition, setEdit, setScope, p6_edit, r30_script, r31_ready } = s;
  if (!r3_schema || !r7_query.length) return null;
  const q = current(r7_query)!.value;
  const qFields = q.encodings.map((e) => e.field).filter((f) => f !== '?');
  const needsField = ['remove_field', 'set_channel', 'set_aggregate', 'toggle_bin', 'add_field'].includes(ed.op);
  const fieldChoices = ed.op === 'add_field' ? [...r3_schema.fields.map((f) => f.name), '*'] : qFields;
  const comp = current(r26_composition);
  const ready = (!needsField || (ed.field && fieldChoices.includes(ed.field))) && (ed.op !== 'set_mark' || ed.mark);

  return (
    <section className="panel">
      <h2>
        <span className="step">6</span> Edit <span className="rid">r28 · r29 → r30</span>
      </h2>
      <div className="form-grid">
        <label>Operation</label>
        <select value={ed.op} onChange={(e) => setEdit({ op: e.target.value as EditOp })}>
          {OPS.map((o) => <option key={o.op} value={o.op}>{o.label}</option>)}
        </select>
        {needsField && (
          <>
            <label>Field</label>
            <select value={ed.field ?? ''} onChange={(e) => setEdit({ field: e.target.value })}>
              <option value="">—</option>
              {fieldChoices.map((f) => <option key={f} value={f}>{f === '*' ? 'count of records' : f}</option>)}
            </select>
          </>
        )}
        {(ed.op === 'add_field' || ed.op === 'set_channel') && (
          <>
            <label>Channel</label>
            <select value={ed.channel ?? 'x'} onChange={(e) => setEdit({ channel: e.target.value as never })}>
              {CHANNELS.map((c) => <option key={c}>{c}</option>)}
            </select>
          </>
        )}
        {ed.op === 'set_aggregate' && (
          <>
            <label>Aggregate</label>
            <select value={ed.aggregate ?? 'mean'} onChange={(e) => setEdit({ aggregate: e.target.value as never })}>
              {AGGREGATES.filter((a) => a !== 'count').map((a) => <option key={a}>{a}</option>)}
            </select>
          </>
        )}
        {ed.op === 'set_mark' && (
          <>
            <label>Mark</label>
            <select value={ed.mark ?? ''} onChange={(e) => setEdit({ mark: e.target.value as Mark })}>
              <option value="">—</option>
              {MARKS.map((m) => <option key={m}>{m}</option>)}
            </select>
          </>
        )}
        <label title="r29">Apply to</label>
        <select value={scope.target} onChange={(e) => setScope({ target: e.target.value as never })}>
          <option value="main">main chart only</option>
          <option value="all_views">main chart and composed views</option>
        </select>
        <label title="r29">Composition layout</label>
        <select value={scope.layout} onChange={(e) => setScope({ layout: e.target.value as never })}>
          <option value="hconcat">side by side</option>
          <option value="vconcat">stacked</option>
        </select>
      </div>
      <button className="primary" disabled={!ready} onClick={p6_edit}>
        Apply edit
      </button>
      {r30_script && (
        <>
          <h3>
            Edit script <span className="rid">r30</span>
          </h3>
          <Code text={r30_script} />
        </>
      )}
      {r31_ready && (
        <>
          <h3>
            Edited views <span className="rid">r31*</span>
          </h3>
          <div className="row gap wrap">
            {isComplete(q) && <VegaChart spec={chartToVl(q.mark as Mark, typedEncodings(q.encodings, r3_schema))} rows={r3_schema.rows} width={200} height={130} />}
            {comp && <VegaChart spec={compositionSpec(comp.value)} rows={r3_schema.rows} />}
          </div>
        </>
      )}
      <Adjustments />
    </section>
  );
}

function Adjustments() {
  const { r32_adjustments: m, p7_apply, r33_adjustment } = useApp();
  if (!m) {
    if (r33_adjustment)
      return (
        <div className="muted small">
          Applied adjustment <span className="rid">r33</span> — see the main chart (r24).
        </div>
      );
    return null;
  }
  return (
    <div className="adjustments">
      <h3>
        <span className="step">7</span> Suggested adjustments <span className="rid">r32*</span>
      </h3>
      <div className={`small ${m.problem ? 'error' : 'ok'}`}>
        {m.problem ? `The edited chart breaks “${m.problem}”. These adjustments satisfy your request’s hard constraints:` : 'The edited chart satisfies your hard constraints. Valid alternatives:'}
      </div>
      {m.adjustments.length === 0 && <div className="muted small">No single-step adjustment satisfies the constraints.</div>}
      {m.adjustments.map((a) => (
        <div key={a.script} className={`adj ${a.relevant ? 'relevant' : ''}`}>
          <div className="row between">
            <code>{a.summary}</code>
            <button onClick={() => p7_apply(a.script)}>Apply</button>
          </div>
        </div>
      ))}
    </div>
  );
}
