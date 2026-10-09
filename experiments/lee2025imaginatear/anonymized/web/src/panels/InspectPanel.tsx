// Process 15 (select in the render → property form → execute) and Process 16 (select → action menu → execute).
import { useEffect, useState } from 'react';
import { api, type FullState } from '../api';
import { ACTIONS, type ActionCategory, type PropertyInstruction } from '../../../server/types';

const ACTION_LABEL: Record<ActionCategory, string> = {
  remove: 'Remove',
  duplicate: 'Duplicate',
  rotate90: 'Rotate 90°',
  drop_to_floor: 'Drop to support',
};

export function InspectPanel({ st, refresh, selectedId, clear }: { st: FullState; refresh: () => void; selectedId?: string; clear: () => void }) {
  const o = st.graph?.objects.find((x) => x.id === selectedId);
  const [props, setProps] = useState<PropertyInstruction | null>(null);
  useEffect(() => {
    setProps(o ? { position: [o.position[0], o.position[2]], elevation: o.position[1], yawDeg: o.yawDeg, scale: o.scale, color: o.color } : null);
  }, [o?.id, st.graph?.version]);

  if (!o || !props) {
    return (
      <div className="panel">
        <h3>P15 / P16 · Inspect & edit</h3>
        <p className="muted">Click an object in the view to select it.</p>
      </div>
    );
  }
  const num = (v: number, set: (n: number) => void, step = 0.05) => (
    <input type="number" step={step} value={Number(v.toFixed(3))} onChange={(e) => set(Number(e.target.value))} />
  );
  const apply = async () => {
    await api.execute({ kind: 'properties', objectId: o.id, props });
    refresh();
  };
  const act = async (a: ActionCategory) => {
    await api.execute({ kind: 'action', objectId: o.id, action: a });
    if (a === 'remove') clear();
    refresh();
  };
  return (
    <div className="panel">
      <h3>P15 / P16 · {o.id}</h3>
      <p className="muted">{o.label} — {o.description} ({o.source})</p>
      <h4>Properties (P15)</h4>
      <div className="form">
        <label>x {num(props.position[0], (n) => setProps({ ...props, position: [n, props.position[1]] }))}</label>
        <label>z {num(props.position[1], (n) => setProps({ ...props, position: [props.position[0], n] }))}</label>
        <label>elevation {num(props.elevation, (n) => setProps({ ...props, elevation: n }))}</label>
        <label>yaw° {num(props.yawDeg, (n) => setProps({ ...props, yawDeg: n }), 5)}</label>
        <label>scale {num(props.scale, (n) => setProps({ ...props, scale: n }), 0.1)}</label>
        <label>colour <input type="color" value={props.color} onChange={(e) => setProps({ ...props, color: e.target.value })} /></label>
      </div>
      <button className="primary" onClick={apply}>Apply properties</button>
      <h4>Actions (P16)</h4>
      <div className="row wrap">
        {ACTIONS.map((a) => (
          <button key={a} className={a === 'remove' ? 'danger' : ''} onClick={() => act(a)}>
            {ACTION_LABEL[a]}
          </button>
        ))}
      </div>
    </div>
  );
}
