// Process 7: objects in reach (tool_8 execute) → pick one (human select) → specify target (human specify)
// → tool_9 execute.
import { api, type FullState } from '../api';

export interface DirectState {
  candidates?: string[]; // r19
  objectId?: string; // r20
  target?: { position: [number, number]; yawDeg: number }; // r21
}

export function DirectPanel({ st, refresh, ds, setDs }: { st: FullState; refresh: () => void; ds: DirectState; setDs: (d: DirectState) => void }) {
  const find = async () => {
    const { candidates } = await api.reachable();
    setDs({ candidates });
  };
  const apply = async () => {
    if (!ds.objectId || !ds.target) return;
    await api.execute({ kind: 'move', objectId: ds.objectId, placement: ds.target });
    setDs({});
    refresh();
  };
  const obj = st.graph?.objects.find((o) => o.id === ds.objectId);
  return (
    <div className="panel">
      <h3>P7 · Rearrange by hand</h3>
      {!st.userPose ? (
        <p className="muted">Localize yourself first (P2, Scan tab).</p>
      ) : (
        <>
          <ol className="howto">
            <li className={ds.candidates ? 'done' : ''}>
              <button onClick={find}>Find objects in view & reach</button>
            </li>
            <li className={ds.objectId ? 'done' : ''}>
              Click a <span className="cand">green</span> object in the view
              {ds.candidates && (
                <div className="chips">
                  {ds.candidates.length === 0 && <span className="muted">none in view — turn around (re-localize)</span>}
                  {ds.candidates.map((id) => (
                    <button key={id} className={`chip ${ds.objectId === id ? 'on' : ''}`} onClick={() => setDs({ ...ds, objectId: id, target: undefined })}>
                      {id}
                    </button>
                  ))}
                </div>
              )}
            </li>
            <li className={ds.target ? 'done' : ''}>
              {obj ? <>Click the floor where <b>{obj.id}</b> should go, then set its rotation</> : 'Choose the target'}
              {ds.target && (
                <label className="slider">
                  rotation {ds.target.yawDeg.toFixed(0)}°
                  <input type="range" min={-180} max={180} value={ds.target.yawDeg} onChange={(e) => setDs({ ...ds, target: { ...ds.target!, yawDeg: Number(e.target.value) } })} />
                </label>
              )}
            </li>
          </ol>
          <div className="row">
            <button className="primary" onClick={apply} disabled={!ds.objectId || !ds.target}>Apply move</button>
            <button className="secondary" onClick={() => setDs({})}>Cancel</button>
          </div>
        </>
      )}
    </div>
  );
}
