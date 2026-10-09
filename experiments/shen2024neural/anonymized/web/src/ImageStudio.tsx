// Image studio for r6 and everything derived from it.
//  P2  r5 -> [model_1 generate]~ -> r6_1
//  P8  r1_3 + r6 -> [human select] r25 + r26 -> [model_3 extract] r23* -> [tool select] r27* -> [tool translate] r1_6
//  P9  r6 -> [human select] r25 -> [model_3 extract] r23* -> [tool select] -> r28* cut-outs
//  P10 r6 -> [human select] r29 -> [tool translate] r30 mask -> [model_1 modify]~ -> r6_2
//  P11 r6 -> [model_4 expand]~ -> r6_3
//  P12 r6 -> [model_2 modify]~ -> r6_4
//  P13 r6 -> [human specify] r31 -> [model_1 modify]~ -> r6_5
//  P14 r6 -> [model_7 translate]~ -> r32
//  P15 r6 -> [model_8 extract] -> r33
//  P17 r6 -> [human specify] r36 -> [model_5 extract] r37 -> [tool assign] -> r38*
import { useState } from 'react';
import type { Rect, Segment } from '../../shared/types';
import { selectSegmentsInRegion, assignLayers } from '../../shared/project';
import { applyTexture } from '../../shared/scene';
import { toDataUrl } from '../../shared/svg';
import { api } from './api';
import { useStudio } from './store';
import { ImageView, Section, download, useJob, type Overlay } from './ui';
import { layerCandidates, subsetSvg } from './svgdom';

interface Derived {
  rep: string;
  title: string;
  items: string[];
  sourceId: string;
}

export function ImageStudio() {
  const s = useStudio();
  const job = useJob();
  const [prompt, setPrompt] = useState(''); // r5
  const [region, setRegion] = useState<Rect | null>(null); // r25 / r29 (one region tool, used by the chosen action)
  const [instruction, setInstruction] = useState(''); // r31
  const [k, setK] = useState(3); // r36
  const [target, setTarget] = useState<string>(''); // r26
  const [segments, setSegments] = useState<{ imageId: string; all: Segment[]; chosen: Segment[] } | null>(null);
  const [derived, setDerived] = useState<Derived[]>([]);
  const img = s.currentImage;
  const targetId = target || s.selectedIds[0] || '';

  const addDerived = (d: Derived) => setDerived((xs) => [d, ...xs]);

  async function generate() {
    const svg = await job.run('model_1 generating image…', () => api.textToImage(prompt));
    if (svg) {
      s.addImage(svg, 'r6_1', prompt);
      setRegion(null);
      setSegments(null);
    }
  }

  async function newVersion(label: string, rep: string, note: string, fn: () => Promise<string>) {
    const svg = await job.run(label, fn);
    if (svg) {
      s.addImage(svg, rep, note);
      setRegion(null);
      setSegments(null);
    }
  }

  /** model_3 extract within r25, then tool select r27*. */
  async function segmentRegion(): Promise<Segment[] | undefined> {
    if (!img || !region) return;
    const all = await api.segment(img.svg, region);
    const chosen = selectSegmentsInRegion(all, region);
    setSegments({ imageId: img.id, all, chosen });
    if (!chosen.length) throw new Error('No segment found inside the region.');
    return chosen;
  }

  async function applyToObject() {
    if (!img || !region || !targetId) return;
    await job.run('Segmenting region (model_3)…', async () => {
      const chosen = await segmentRegion();
      if (!chosen) return;
      const ids = chosen.flatMap((c) => c.elementIds);
      const crop = chosen.map((c) => c.bbox).reduce((a, b) => ({ x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.max(a.x + a.w, b.x + b.w) - Math.min(a.x, b.x), h: Math.max(a.y + a.h, b.y + b.h) - Math.min(a.y, b.y) }));
      const name = s.scene.objects.find((o) => o.id === targetId)?.name ?? 'object';
      const tex = subsetSvg(img.svg, ids, crop);
      s.commitScene((cur) => applyTexture(cur, targetId, tex), 'r1_6', `textured ${name} from image region`);
    });
  }

  async function cutOut() {
    if (!img || !region) return;
    await job.run('Segmenting region (model_3)…', async () => {
      const chosen = await segmentRegion();
      if (!chosen) return;
      addDerived({ rep: 'r28*', title: 'Cut-outs', sourceId: img.id, items: chosen.map((c) => subsetSvg(img.svg, c.elementIds, c.bbox)) });
    });
  }

  async function depthLayers() {
    if (!img) return;
    await job.run('Estimating depth (model_5)…', async () => {
      const candidates = layerCandidates(img.svg);
      const depth = await api.depth(img.svg, k, candidates); // r37
      const layers = assignLayers(depth, k); // [tool assign]
      addDerived({ rep: 'r38*', title: `Depth layers (far → near, k=${k})`, sourceId: img.id, items: layers.map((ids) => subsetSvg(img.svg, ids)) });
    });
  }

  async function removeBackground() {
    if (!img) return;
    await job.run('Extracting foreground (model_8)…', async () => {
      const fg = await api.foreground(img.svg);
      addDerived({ rep: 'r33', title: 'Foreground', sourceId: img.id, items: [subsetSvg(img.svg, fg)] });
    });
  }

  async function texture() {
    if (!img) return;
    const svg = await job.run('Translating to tileable texture (model_7)…', () => api.toTexture(img.svg));
    if (svg) addDerived({ rep: 'r32', title: 'Tileable texture', sourceId: img.id, items: [svg] });
  }

  const overlays: Overlay[] =
    segments && img && segments.imageId === img.id
      ? [
          ...segments.all.filter((g) => !segments.chosen.includes(g)).map((g) => ({ rect: g.bbox, color: '#868e96', label: g.label, dashed: true })),
          ...segments.chosen.map((g) => ({ rect: g.bbox, color: '#1c7ed6', label: g.label })),
        ]
      : [];

  const busy = !!job.busy;

  return (
    <aside className="studio">
      <h2>Image studio <code className="rep">r6</code></h2>
      <Section title="Prompt" rep="r5">
        <textarea rows={3} value={prompt} onChange={(e) => setPrompt(e.target.value)} placeholder="e.g. a lighthouse on a cliff at sunset" onKeyDown={(e) => e.key === 'Enter' && (e.metaKey || e.ctrlKey) && prompt.trim() && generate()} />
        <button className="primary" disabled={!prompt.trim() || busy} onClick={generate}>
          Generate image
        </button>
      </Section>
      {job.status}

      {img ? (
        <>
          <Section title="Current image" rep={img.rep} aside={<button className="link" onClick={() => download(img.svg, img.rep)}>download</button>}>
            <ImageView svg={img.svg} region={region} onRegion={setRegion} overlays={overlays} />
            <small className="muted">{region ? `Region ${Math.round(region.w)}×${Math.round(region.h)} selected` : 'Drag on the image to select a region (r25 / r29).'} · {img.note}</small>
          </Section>

          <Section title="Region actions">
            <div className="actions">
              <button disabled={!region || busy} onClick={() => newVersion('Inpainting region (model_1)…', 'r6_2', 'inpainted region', () => api.inpaint(img.svg, [region!]))} title="P10: regenerate the region (r29 → mask r30)">
                Inpaint
              </button>
              <button disabled={!region || busy} onClick={cutOut} title="P9: segment and cut out what is in the region">
                Cut out
              </button>
            </div>
            <div className="actions">
              <select value={targetId} onChange={(e) => setTarget(e.target.value)} title="r26: target object in the scene">
                <option value="">— target object —</option>
                {s.scene.objects.map((o) => (
                  <option key={o.id} value={o.id}>{o.name}</option>
                ))}
              </select>
              <button disabled={!region || !targetId || busy} onClick={applyToObject} title="P8: texture the target object with the region's segment">
                Apply to object
              </button>
            </div>
          </Section>

          <Section title="Image actions">
            <div className="actions">
              <button disabled={busy} onClick={() => newVersion('Expanding (model_4)…', 'r6_3', 'expanded', () => api.expand(img.svg))}>Expand</button>
              <button disabled={busy} onClick={() => newVersion('Making a variation (model_2)…', 'r6_4', 'variation', () => api.variation(img.svg))}>Variation</button>
              <button disabled={busy} onClick={texture}>Tileable texture</button>
              <button disabled={busy} onClick={removeBackground}>Remove background</button>
            </div>
            <div className="actions">
              <input value={instruction} onChange={(e) => setInstruction(e.target.value)} placeholder="edit instruction (r31), e.g. make it winter" />
              <button disabled={!instruction.trim() || busy} onClick={() => newVersion('Editing (model_1)…', 'r6_5', instruction, () => api.edit(img.svg, instruction))}>Edit</button>
            </div>
            <div className="actions">
              <label>
                layers (r36) <input type="number" min={2} max={8} value={k} onChange={(e) => setK(Math.max(2, Math.min(8, +e.target.value || 2)))} style={{ width: 52 }} />
              </label>
              <button disabled={busy} onClick={depthLayers}>Split into depth layers</button>
            </div>
          </Section>
        </>
      ) : (
        <p className="muted">Generate an image to start.</p>
      )}

      {s.images.length > 0 && (
        <Section title="Versions" rep="r6_*">
          <div className="strip">
            {[...s.images].reverse().map((d) => (
              <button key={d.id} className={`thumbbtn ${img?.id === d.id ? 'on' : ''}`} onClick={() => { s.setCurrentImageId(d.id); setRegion(null); }} title={d.note}>
                <img src={toDataUrl(d.svg)} alt="" />
                <code className="rep">{d.rep}</code>
              </button>
            ))}
          </div>
        </Section>
      )}

      {derived.map((d, n) => (
        <Section key={n} title={d.title} rep={d.rep} aside={<button className="link" onClick={() => setDerived(derived.filter((x) => x !== d))}>×</button>}>
          <div className="strip wrap">
            {d.items.map((svg, j) => (
              <figure key={j} className={d.rep === 'r32' ? 'tiled' : ''}>
                {d.rep === 'r32' ? <div className="tile" style={{ backgroundImage: `url("${toDataUrl(svg)}")` }} /> : <ImageView svg={svg} className="small" checker />}
                <figcaption>
                  {d.rep === 'r38*' ? `layer ${j + 1}` : ''} <button className="link" onClick={() => download(svg, `${d.rep.replace('*', '')}_${j + 1}`)}>download</button>
                </figcaption>
              </figure>
            ))}
          </div>
        </Section>
      ))}
    </aside>
  );
}
