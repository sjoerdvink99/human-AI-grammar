import { useEffect, useRef, useState } from 'react';
import { AssocCard, Field, Segmented, Status, useBusy } from '../components/common';
import { chooseVariant, extractContour, generateVariants, refineElements, selectContour } from '../flow';
import { useStore } from '../store';
import type { Point, VariantSettings, VisualSettings } from '../types';

// P2: [human specify] association_variant_settings → [model_2 generate]~ → [model_2 select] → [human select] association_2
export function VariantsPanel() {
  const { association, associationHistory, variantSettings: vs, associationVariants, associationVariantsRaw, set } = useStore();
  const busy = useBusy('variants');
  const upd = (p: Partial<VariantSettings>) => set({ variantSettings: { ...vs, ...p } });
  if (!association) return <p className="hint">Choose an association first.</p>;
  return (
    <div className="side-body">
      <p>Current: <strong>{association.concept}</strong> <span className="hint">(version {associationHistory.length})</span></p>
      <form className="form" onSubmit={(e) => { e.preventDefault(); generateVariants(); }}>
        <Field label="Direction"><Segmented value={vs.direction} options={['closer', 'further', 'funnier', 'more poetic'] as const} onChange={(direction) => upd({ direction })} /></Field>
        <Field label="Note"><input value={vs.note} placeholder="e.g. something with animals" onChange={(e) => upd({ note: e.target.value })} /></Field>
        <Field label="Keep"><input type="number" min={2} max={8} value={vs.count} onChange={(e) => upd({ count: Math.max(2, Math.min(8, +e.target.value || 4)) })} /></Field>
        <button className="primary" disabled={busy}>Generate variants</button>
        <Status k="variants" />
      </form>
      {busy && associationVariantsRaw.length > 0 && <p className="hint">{associationVariantsRaw.length} variants generated, filtering…</p>}
      <div className="stack">
        {associationVariants.map((a) => <AssocCard key={a.id} a={a} onClick={() => chooseVariant(a)} />)}
      </div>
      {associationVariants.length > 0 && <p className="hint">Choosing a variant replaces the association and restarts from “Describe”.</p>}
    </div>
  );
}

// P3: [human modify] chosen_elements + visual_settings → [model_2 modify]~ → loop back
export function RefinePanel() {
  const { description, chosenElements, visualSettings, refineHistory } = useStore();
  const busy = useBusy('refine');
  const [els, setEls] = useState<string[]>([]);
  const [vs, setVs] = useState<VisualSettings>(visualSettings);
  const [newEl, setNewEl] = useState('');
  useEffect(() => { setEls(chosenElements.map((e) => e.text)); setVs(visualSettings); }, [chosenElements, visualSettings]);
  if (!description) return <p className="hint">Choose a description and elements first.</p>;
  const updVs = (p: Partial<VisualSettings>) => setVs({ ...vs, ...p });
  return (
    <div className="side-body">
      <p className="hint">{description}</p>
      <h4>Elements</h4>
      <div className="stack">
        {els.map((t, i) => (
          <div key={i} className="el-row">
            <input value={t} onChange={(e) => setEls(els.map((x, j) => (j === i ? e.target.value : x)))} />
            <button onClick={() => setEls(els.filter((_, j) => j !== i))} aria-label="remove">×</button>
          </div>
        ))}
        <form className="el-row" onSubmit={(e) => { e.preventDefault(); if (newEl.trim()) { setEls([...els, newEl.trim()]); setNewEl(''); } }}>
          <input value={newEl} placeholder="add an element" onChange={(e) => setNewEl(e.target.value)} />
          <button>+</button>
        </form>
      </div>
      <h4>Visual settings</h4>
      <div className="form">
        <Field label="Tone"><Segmented value={vs.tone} options={['playful', 'poetic', 'surreal', 'dramatic'] as const} onChange={(tone) => updVs({ tone })} /></Field>
        <Field label="Scene"><input value={vs.scene} onChange={(e) => updVs({ scene: e.target.value })} /></Field>
        <Field label="Complexity"><Segmented value={vs.complexity} options={['minimal', 'moderate', 'rich'] as const} onChange={(complexity) => updVs({ complexity })} /></Field>
      </div>
      <button className="primary" disabled={busy || els.filter((e) => e.trim()).length === 0} onClick={() => refineElements(els.filter((e) => e.trim()), vs)}>Refine with AI</button>
      <Status k="refine" />
      {refineHistory.length > 0 && (
        <details>
          <summary>Earlier rounds ({refineHistory.length})</summary>
          {refineHistory.map((r, i) => <p key={i} className="hint">#{i + 1}: {r.elements.join(', ')} · {r.visualSettings.tone}, {r.visualSettings.complexity}</p>)}
        </details>
      )}
      <p className="hint">Refining resets the layout and reference images.</p>
    </div>
  );
}

// P5: [tool_2 extract] object_contour → [human select] contour_region → [tool_2 translate] contour_sketch
export function ContourPanel() {
  const { foundObject, objectContour, contourRegion, contourSketch } = useStore();
  const svgRef = useRef<SVGSVGElement>(null);
  const [drag, setDrag] = useState<{ a: Point; b: Point } | null>(null);
  if (!foundObject) return <p className="hint">Find an object first.</p>;
  const { width: w, height: h } = foundObject;
  const toLocal = (e: React.PointerEvent): Point => {
    const pt = svgRef.current!.createSVGPoint();
    pt.x = e.clientX; pt.y = e.clientY;
    const p = pt.matrixTransform(svgRef.current!.getScreenCTM()!.inverse());
    return { x: p.x, y: p.y };
  };
  const sel = new Set(contourRegion);
  return (
    <div className="side-body">
      <button className={objectContour ? '' : 'primary'} onClick={extractContour}>{objectContour ? 'Re-extract contour' : 'Extract contour'}</button>
      {objectContour && (
        <>
          <p className="hint">Drag a rectangle over the part of the outline you want as a sketch line.</p>
          <svg
            ref={svgRef}
            className="contour"
            viewBox={`0 0 ${w} ${h}`}
            onPointerDown={(e) => { (e.target as Element).setPointerCapture?.(e.pointerId); const p = toLocal(e); setDrag({ a: p, b: p }); }}
            onPointerMove={(e) => drag && setDrag({ ...drag, b: toLocal(e) })}
            onPointerUp={() => { if (drag) selectContour({ x: drag.a.x, y: drag.a.y, w: drag.b.x - drag.a.x, h: drag.b.y - drag.a.y }); setDrag(null); }}
          >
            <image href={foundObject.dataUrl} width={w} height={h} opacity={0.35} />
            <polygon points={objectContour.map((p) => `${p.x},${p.y}`).join(' ')} className="outline" />
            {objectContour.map((p, i) => sel.has(i) && <circle key={i} cx={p.x} cy={p.y} r={Math.max(1.5, w / 120)} className="sel" />)}
            {drag && <rect x={Math.min(drag.a.x, drag.b.x)} y={Math.min(drag.a.y, drag.b.y)} width={Math.abs(drag.b.x - drag.a.x)} height={Math.abs(drag.b.y - drag.a.y)} className="marquee" />}
          </svg>
          <p className="hint">{objectContour.length} contour points · {contourRegion.length} selected</p>
        </>
      )}
      {contourSketch && (
        <>
          <h4>Contour sketch</h4>
          <img className="thumb" src={contourSketch} alt="contour sketch" />
          <a className="btn" href={contourSketch} download="contour-sketch.png">Download</a>
        </>
      )}
    </div>
  );
}
