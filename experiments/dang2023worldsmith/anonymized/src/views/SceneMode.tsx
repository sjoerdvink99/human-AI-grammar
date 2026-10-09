// Process 9: (r3 + r23*) -> [human compose] -> (r24 elements* + r25 layout) -> [human specify] (r26 description)
//   -> [tool translate] (r27 layout spec) -> [model compose]~ -> (r28 scene, alongside r24 r25 r26)
// Process 10: [human modify] layout (r25_2) -> [tool translate] (r27_2) -> [model compose]~ -> (r28_2)
import { useMemo, useState } from 'react';
import type { LayoutItem, Visual } from '../../shared/types.ts';
import { runModel } from '../api.ts';
import { BoxCanvas, PALETTE } from '../components/BoxCanvas.tsx';
import { ReferenceInput } from '../components/ReferenceInput.tsx';
import { VisualImg, visualSrc } from '../components/VisualImg.tsx';
import { useApp } from '../state.tsx';
import { translateLayout } from '../tools/regions.ts';

function defaultBox(i: number) {
  const col = i % 3;
  const row = Math.floor(i / 3) % 3;
  return { x: 24 + col * 160, y: 24 + row * 160, w: 144, h: 144 };
}

export function SceneMode() {
  const { state, update } = useApp();
  const sc = state.scene;
  const [active, setActive] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [upload, setUpload] = useState<Visual | null>(null);
  const [shown, setShown] = useState<number | null>(null);
  const set = (patch: Partial<typeof sc>) => update((s) => ({ ...s, scene: { ...s.scene, ...patch } }));

  // r23* candidates: graph images, latest generations, and the working image
  const pool = useMemo(() => {
    const seen = new Set<string>();
    const out: Visual[] = [];
    const add = (v: Visual | null | undefined) => {
      if (v && !seen.has(v.id)) {
        seen.add(v.id);
        out.push(v);
      }
    };
    add(state.working);
    state.generations.forEach(add);
    state.graph.nodes.forEach((n) => n.type === 'image' && add(n.image));
    return out;
  }, [state.working, state.generations, state.graph]);

  const addElement = (v: Visual) => {
    if (sc.elements.some((e) => e.id === v.id)) return;
    const i = sc.elements.length;
    set({ elements: [...sc.elements, v], layout: [...sc.layout, { elementId: v.id, box: defaultBox(i), note: '' }] });
    setActive(v.id);
  };
  const removeElement = (id: string) =>
    set({ elements: sc.elements.filter((e) => e.id !== id), layout: sc.layout.filter((l) => l.elementId !== id) });
  const setItem = (id: string, patch: Partial<LayoutItem>) =>
    set({ layout: sc.layout.map((l) => (l.elementId === id ? { ...l, ...patch } : l)) });
  const move = (id: string, d: -1 | 1) => {
    const i = sc.layout.findIndex((l) => l.elementId === id);
    const j = i + d;
    if (i < 0 || j < 0 || j >= sc.layout.length) return;
    const layout = sc.layout.slice();
    [layout[i], layout[j]] = [layout[j], layout[i]];
    set({ layout });
  };

  const startFromWorking = () => {
    if (!state.working) return;
    set({ elements: [state.working], layout: [{ elementId: state.working.id, box: { x: 0, y: 0, w: 512, h: 512 }, note: 'background' }], results: [] });
  };

  const compose = async () => {
    const ordered = sc.layout.map((l) => sc.elements.find((e) => e.id === l.elementId)).filter((e): e is Visual => !!e);
    const layout = translateLayout(sc.layout); // [tool translate] r25 -> r27
    setBusy(true);
    setError('');
    try {
      const r28 = await runModel({ op: 'composeScene', description: sc.description.trim(), elements: ordered, layout }, 0);
      update((s) => ({ ...s, scene: { ...s.scene, results: [...s.scene.results, r28] } }));
      setShown(null);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const current = shown != null ? sc.results[shown] : sc.results[sc.results.length - 1];
  const spec = translateLayout(sc.layout);

  return (
    <div className="mode">
      <section className="panel">
        <h2>
          <span className="tag">P9</span> Elements
        </h2>
        <div className="row">
          <button onClick={startFromWorking} disabled={!state.working}>
            Start new scene from working image
          </button>
        </div>
        <h4>Add images</h4>
        {pool.length === 0 && <p className="hint">Generate images in the Workspace first, or upload one below.</p>}
        <div className="pool">
          {pool.map((v) => (
            <button key={v.id} className={`thumb ${sc.elements.some((e) => e.id === v.id) ? 'chosen' : ''}`} onClick={() => addElement(v)} title="Add to scene">
              <VisualImg visual={v} size={64} />
            </button>
          ))}
        </div>
        <details>
          <summary>Upload or sketch an element</summary>
          <ReferenceInput value={upload} onChange={setUpload} size={220} />
          <button className="small" disabled={!upload} onClick={() => upload && (addElement(upload), setUpload(null))}>
            Add to scene
          </button>
        </details>
        <h4>Layout order (back → front)</h4>
        {sc.layout.map((l, i) => {
          const el = sc.elements.find((e) => e.id === l.elementId);
          return (
            <div key={l.elementId} className={`instr ${active === l.elementId ? 'active' : ''}`} onClick={() => setActive(l.elementId)}>
              <span className="dot" style={{ background: PALETTE[i % PALETTE.length] }}>{i + 1}</span>
              {el && <VisualImg visual={el} size={36} />}
              <input value={l.note} placeholder="what this is (optional)" onChange={(e) => setItem(l.elementId, { note: e.target.value })} />
              <button className="small" onClick={() => move(l.elementId, -1)} title="Send back">↑</button>
              <button className="small" onClick={() => move(l.elementId, 1)} title="Bring forward">↓</button>
              <button className="small" onClick={() => removeElement(l.elementId)} title="Remove">×</button>
            </div>
          );
        })}
      </section>

      <section className="panel">
        <h2>Layout</h2>
        <p className="hint">Drag elements to place them; drag a corner to resize.</p>
        <BoxCanvas
          size={440}
          allowDraw={false}
          activeId={active}
          onActivate={setActive}
          items={sc.layout.map((l, i) => ({
            id: l.elementId,
            box: l.box,
            color: PALETTE[i % PALETTE.length],
            label: String(i + 1),
            image: sc.elements.find((e) => e.id === l.elementId),
          }))}
          onChange={(id, box) => setItem(id, { box })}
        />
        <label>
          Scene description
          <textarea rows={3} value={sc.description} placeholder="e.g. a cozy reading nook at night, watercolor" onChange={(e) => set({ description: e.target.value })} />
        </label>
        <details className="spec">
          <summary>What the model receives</summary>
          <ul>
            {spec.map((s) => (
              <li key={s.index}>
                Element {s.index + 1}: {s.instruction} — {s.location} [{s.box.x},{s.box.y},{s.box.w}×{s.box.h}]
              </li>
            ))}
          </ul>
        </details>
        <button className="primary" disabled={busy || !sc.layout.length || !sc.description.trim()} onClick={compose}>
          {busy ? 'Composing…' : sc.results.length ? 'Recompose with this layout (P10)' : 'Compose scene'}
        </button>
        {error && <p className="err">{error}</p>}
      </section>

      <section className="panel grow">
        <h2>Composed scene</h2>
        {busy && (
          <div className="placeholder big">
            <div className="spinner" /> composing…
          </div>
        )}
        {!busy && !current && <p className="hint">The composed scene appears here. Change the layout and recompose to compare versions.</p>}
        {current && !busy && (
          <>
            <VisualImg visual={current} size={440} className="frame" />
            <a className="small" download="scene.svg" href={visualSrc(current)}>
              Download
            </a>
          </>
        )}
        {sc.results.length > 1 && (
          <div className="strip">
            {sc.results.map((r, i) => (
              <button key={r.id} className={`thumb ${r === current ? 'chosen' : ''}`} onClick={() => setShown(i)}>
                <VisualImg visual={r} size={64} />
                <span>v{i + 1}</span>
              </button>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
