// Actions on a multi-selection of graph nodes: P8 (combine, deterministic), P10 (blend with AI), P12 (compare with AI).
import { useSession } from '../store';
import { svgDataUri } from '../lib/execute';
import { effectiveCode, graphContext } from '../lib/effective';
import { combineSpecs } from '../lib/combine';
import { api } from '../api';
import { COMBINE_OPS, type CombineOp } from '../lib/types';

const OP_LABEL: Record<CombineOp, string> = { hconcat: '⇆ Side by side', vconcat: '⇅ Stacked', layer: '◫ Overlay (layer)' };

export function SelectionPanel() {
  const { state, dispatch, getNode, addChart, runJob } = useSession();
  const nodes = state.selection.map(getNode).filter((n) => !!n);
  const sources = () => nodes.map((n) => ({ id: n.id, label: n.label, code: effectiveCode(n) })); // r26* / r38*
  const ids = nodes.map((n) => n.id);

  // P8: [human specify] r22 → [tool_1 extract] r23 → [tool_2 execute] r24 → [tool_1 compose] r3_4
  const combine = (op: CombineOp) =>
    runJob(`Combine ${ids.join(', ')} (${op})`, async () => {
      const code = combineSpecs(sources().map((s) => s.code), op);
      await addChart({ label: `${op}: ${ids.join(' + ')}`, origin: 'combine', combineOp: op, code }, ids);
    });

  // P10: extract r26* → compose r27 → [model generate]~ r28 → [model generate]~ r29 → execute → compose r3_5
  const blend = () =>
    runJob(`AI blend of ${ids.join(', ')}`, async () => {
      const { instruction, code } = await api.blend(sources(), graphContext(state.graph));
      await addChart({ label: `Blend: ${ids.join(' + ')}`, origin: 'blend', instruction, code }, ids);
    });

  // P12: extract r38* → compose r39 → [model extract]~ r40
  const compare = () =>
    runJob(`AI comparison of ${ids.join(', ')}`, async () => {
      const r = await api.compare(sources());
      dispatch({ type: 'addComparison', comparison: { ...r, nodeIds: ids } });
    });

  return (
    <div className="panel selection-panel">
      <h2>{nodes.length} charts selected</h2>
      <div className="selection-thumbs">
        {nodes.map((n, i) => (
          <figure key={n.id}>
            {n.svg && <img src={svgDataUri(n.svg)} alt={n.label} />}
            <figcaption>{i + 1}. {n.id} — {n.label}</figcaption>
          </figure>
        ))}
      </div>
      <h3>Combine (no AI)</h3>
      <div className="row wrap">
        {COMBINE_OPS.map((op) => (
          <button key={op} onClick={() => combine(op)}>{OP_LABEL[op]}</button>
        ))}
      </div>
      <h3>With AI</h3>
      <div className="row wrap">
        <button className="primary" onClick={blend} title="The model writes an instruction for one chart that blends the selection, then builds it">✦ Blend into a new chart</button>
        <button onClick={compare} title="The model explains how the selected charts differ">⚖ Compare</button>
      </div>
      <p className="hint">Shift/⌘-click nodes in the graph to change the selection; order follows click order.</p>
      <button onClick={() => dispatch({ type: 'select', ids: [] })}>Clear selection</button>
    </div>
  );
}
