// Left sidebar: object list + property editor (P1/P5 [human generate] on r1), camera (r2),
// and the version history of r1 (revert to any earlier version).
import type { ObjKind, SceneObject, Vec3 } from '../../shared/types';
import { DEFAULT_CAMERA } from '../../shared/scene';
import { useStudio } from './store';
import { toDataUrl } from '../../shared/svg';

export function Inspector() {
  const s = useStudio();
  const sel = s.scene.objects.filter((o) => s.selectedIds.includes(o.id));
  const one = sel.length === 1 ? sel[0] : null;

  const update = (patch: Partial<SceneObject>) => {
    if (!one) return;
    s.commitScene({ objects: s.scene.objects.map((o) => (o.id === one.id ? { ...o, ...patch } : o)) }, 'r1_2', `edited ${one.name}`);
  };
  const vec = (key: 'position' | 'size', i: number, v: number) => {
    if (!one || !Number.isFinite(v)) return;
    const next = [...one[key]] as Vec3;
    next[i] = key === 'size' ? Math.max(0.05, v) : v;
    update({ [key]: next } as Partial<SceneObject>);
  };

  return (
    <aside className="inspector">
      <h2>Scene <code className="rep">r1</code></h2>
      <ul className="objlist">
        {s.scene.objects.map((o) => (
          <li key={o.id} className={s.selectedIds.includes(o.id) ? 'on' : ''} onClick={(e) => s.setSelectedIds(e.shiftKey ? [...new Set([...s.selectedIds, o.id])] : [o.id])}>
            <span className="swatch" style={{ background: o.texture ? `center/cover url("${toDataUrl(o.texture)}")` : o.color }} />
            {o.name} <small>{o.kind}</small>
          </li>
        ))}
      </ul>

      {one && (
        <div className="props">
          <label>
            Name <input value={one.name} onChange={(e) => update({ name: e.target.value })} />
          </label>
          <label>
            Kind
            <select value={one.kind} onChange={(e) => update({ kind: e.target.value as ObjKind })}>
              {['box', 'sphere', 'cylinder', 'billboard'].map((k) => (
                <option key={k}>{k}</option>
              ))}
            </select>
          </label>
          <label>
            Colour <input type="color" value={one.color} onChange={(e) => update({ color: e.target.value })} />
          </label>
          {(['position', 'size'] as const).map((key) => (
            <div key={key} className="vec">
              <span>{key}</span>
              {[0, 1, 2].map((i) => (
                <input key={i} type="number" step={0.25} value={one[key][i]} onChange={(e) => vec(key, i, parseFloat(e.target.value))} title={['x', 'y', 'z'][i]} />
              ))}
            </div>
          ))}
          <label>
            Rotation <input type="range" min={-180} max={180} value={one.rotationY} onChange={(e) => update({ rotationY: +e.target.value })} />
          </label>
          {one.texture && (
            <button onClick={() => update({ texture: undefined })}>Remove texture</button>
          )}
        </div>
      )}
      {sel.length > 1 && <p className="muted">{sel.length} objects selected</p>}

      <h2>Camera <code className="rep">r2</code></h2>
      <div className="props">
        {(['azimuth', 'elevation', 'distance'] as const).map((k) => (
          <label key={k}>
            {k}
            <input type="range" min={k === 'distance' ? 2 : k === 'elevation' ? 2 : -180} max={k === 'distance' ? 40 : k === 'elevation' ? 85 : 180} step={0.5}
              value={k === 'azimuth' ? ((((s.camera.azimuth + 180) % 360) + 360) % 360) - 180 : s.camera[k]}
              onChange={(e) => s.setCamera({ ...s.camera, [k]: +e.target.value })} />
          </label>
        ))}
        <button onClick={() => s.setCamera(DEFAULT_CAMERA)}>Reset camera</button>
      </div>

      <h2>Scene versions</h2>
      <ol className="versions">
        {[...s.versions].reverse().map((v) => (
          <li key={v.id}>
            <code className="rep">{v.rep}</code> {v.note}
            <button className="link" onClick={() => s.commitScene(v.scene, v.rep, `reverted to: ${v.note}`)}>revert</button>
          </li>
        ))}
        {!s.versions.length && <li className="muted">No edits yet.</li>}
      </ol>
    </aside>
  );
}
