// P4.3 [human modify]: objects_1 + step_objects_1 -> objects_2 + step_objects_2
import { useState } from 'react';
import { setState, useAppState } from '../store';
import { newId } from '../review';

export function ObjectsTask() {
  const s = useAppState();
  const objects = s.objects_2 ?? [];
  const steps = [...(s.steps_2 ?? [])].sort((a, b) => a.start - b.start);
  const so = s.step_objects_2 ?? [];
  const [name, setName] = useState('');

  const linked = (stepId: string, objId: string) => !!so.find((x) => x.stepId === stepId)?.objectIds.includes(objId);
  const toggle = (stepId: string, objId: string) => {
    const has = so.some((x) => x.stepId === stepId);
    const next = (has ? so : [...so, { stepId, objectIds: [] }]).map((x) =>
      x.stepId !== stepId ? x : { ...x, objectIds: x.objectIds.includes(objId) ? x.objectIds.filter((i) => i !== objId) : [...x.objectIds, objId] });
    setState({ step_objects_2: next });
  };
  const rename = (id: string, n: string) => setState({ objects_2: objects.map((o) => (o.id === id ? { ...o, name: n } : o)) });
  const remove = (id: string) => setState({ objects_2: objects.filter((o) => o.id !== id), step_objects_2: so.map((x) => ({ ...x, objectIds: x.objectIds.filter((i) => i !== id) })) });
  const add = () => {
    const n = name.trim().toLowerCase();
    if (!n || objects.some((o) => o.name === n)) return;
    setState({ objects_2: [...objects, { id: newId('o'), name: n }] });
    setName('');
  };
  const original = new Set((s.objects_1 ?? []).map((o) => o.id));

  return (
    <div>
      <p className="muted">Fix object names, remove wrong ones, add missing ones, and tick which steps use each object.</p>
      <div className="matrix-wrap">
        <table className="matrix">
          <thead>
            <tr>
              <th>Object</th>
              {steps.map((st, i) => <th key={st.id} title={st.description}>{i + 1}</th>)}
              <th />
            </tr>
          </thead>
          <tbody>
            {objects.map((o) => (
              <tr key={o.id} className={original.has(o.id) ? '' : 'added'}>
                <td><input value={o.name} onChange={(e) => rename(o.id, e.target.value)} /></td>
                {steps.map((st) => (
                  <td key={st.id} className="cell"><input type="checkbox" checked={linked(st.id, o.id)} onChange={() => toggle(st.id, o.id)} aria-label={`${o.name} used in step`} /></td>
                ))}
                <td><button className="tiny danger" onClick={() => remove(o.id)}>✕</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="row">
        <input value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && add()} placeholder="add an object, e.g. spatula" />
        <button onClick={add}>+ Add object</button>
      </div>
      <h4>Steps</h4>
      <ol className="small">
        {steps.map((st) => <li key={st.id}>{st.description}</li>)}
      </ol>
    </div>
  );
}
