// r40 (comparison text) with P13: [human select] a point (r41) → [tool_1 extract] the code it refers to (r42)
// → [human specify] r43 → [tool_1 compose] r44 → [model modify]~ r45 → execute → compose r3_7.
import { useState } from 'react';
import { useSession } from '../store';
import { effectiveCode } from '../lib/effective';
import { svgDataUri } from '../lib/execute';
import { api } from '../api';
import type { Comparison } from '../lib/types';

export function ComparePanel({ comparison, index }: { comparison: Comparison; index: number }) {
  const { dispatch, getNode, addChart, runJob } = useSession();
  const [picked, setPicked] = useState<{ point: number; nodeId: string }>();
  const [instruction, setInstruction] = useState('');
  const target = picked ? getNode(picked.nodeId) : undefined;

  const apply = () => {
    if (!target || !instruction.trim()) return;
    const instr = instruction.trim();
    const code = effectiveCode(target); // r42
    runJob(`AI edit of ${target.id} from comparison`, async () => {
      const { code: newCode } = await api.modify(code, instr);
      await addChart({ label: instr.slice(0, 48), origin: 'compare-followup', instruction: instr, code: newCode }, [target.id]);
    });
    setInstruction('');
    setPicked(undefined);
  };

  return (
    <div className="panel compare-panel">
      <div className="row space">
        <h2>Comparison of {comparison.nodeIds.join(', ')}</h2>
        <button onClick={() => dispatch({ type: 'removeComparison', index })} title="Close">✕</button>
      </div>
      {comparison.summary && <p>{comparison.summary}</p>}
      <ul className="compare-points">
        {comparison.points.map((p, i) => (
          <li key={i} className={picked?.point === i ? 'picked' : ''}>
            <span className="point-text" onClick={() => { const id = p.nodeIds.find((x) => getNode(x)); if (id) setPicked({ point: i, nodeId: id }); }}>{p.text}</span>
            <span className="row">
              {p.nodeIds.map((id) => (
                <button
                  key={id}
                  className={`chip ${picked?.point === i && picked.nodeId === id ? 'active' : ''}`}
                  onClick={() => setPicked({ point: i, nodeId: id })}
                  disabled={!getNode(id)}
                  title={getNode(id) ? `Act on ${id}` : `${id} was deleted`}
                >
                  {id}
                </button>
              ))}
            </span>
          </li>
        ))}
      </ul>
      {picked && target && (
        <div className="followup">
          <div className="row">
            {target.svg && <img className="mini" src={svgDataUri(target.svg)} alt={target.label} />}
            <div className="hint">
              About “{comparison.points[picked.point].text}” — describe how to change <b>{target.id}</b>:
            </div>
          </div>
          <textarea rows={2} value={instruction} onChange={(e) => setInstruction(e.target.value)} placeholder="e.g. use the same color scheme as the other chart" />
          <div className="row">
            <button className="primary" disabled={!instruction.trim()} onClick={apply}>✦ Edit {target.id} with AI</button>
            <button onClick={() => setPicked(undefined)}>Cancel</button>
          </div>
        </div>
      )}
      {!picked && <p className="hint">Click a point (or a chart id next to it) to follow up on it.</p>}
    </div>
  );
}
