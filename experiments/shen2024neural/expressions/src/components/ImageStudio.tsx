// Image studio: P2 (text -> image) and the operations on generated images: P6–P15, P17.
import { useEffect, useRef, useState } from 'react';
import * as ops from '../ops';
import { getState, setState, useStore } from '../state/store';
import type { ImageAsset, ImageKind, Rect01 } from '../state/types';
import { ActionButton, run, Svg, Tag, toast } from './ui';

const KIND_LABEL: Record<ImageKind, string> = {
  text_image: 'text image', sketch_image: 'sketch image', view_image: 'view image', referenced_image: 'referenced image',
  semantic_image: 'semantic image', converted_sketch: 'converted sketch', contour_sketch: 'contours', image_layer: 'layer',
  extracted_asset: 'asset', render: 'render',
};

const FILTERS: { key: string; label: string; kinds: ImageKind[] | null }[] = [
  { key: 'all', label: 'All', kinds: null },
  { key: 'gen', label: 'Generated', kinds: ['text_image', 'sketch_image', 'view_image', 'referenced_image', 'semantic_image'] },
  { key: 'sketch', label: 'Sketches', kinds: ['converted_sketch', 'contour_sketch'] },
  { key: 'assets', label: 'Assets', kinds: ['extracted_asset'] },
  { key: 'layers', label: 'Layers', kinds: ['image_layer'] },
];

export function ImageStudio() {
  const images = useStore((s) => s.images);
  const selectedId = useStore((s) => s.selectedImageId);
  const [prompt, setPrompt] = useState('');
  const [filter, setFilter] = useState('all');
  const kinds = FILTERS.find((f) => f.key === filter)!.kinds;
  const shown = images.filter((i) => !kinds || kinds.includes(i.kind));
  const selected = images.find((i) => i.id === selectedId) ?? null;

  return (
    <section className="panel studio">
      <header className="panel-head"><h2>Image studio</h2><span className="muted">P2, P6–P15, P17</span></header>
      <div className="flow">
        <label>Text prompt <Tag>text_prompt</Tag></label>
        <textarea value={prompt} onChange={(e) => setPrompt(e.target.value)} placeholder="e.g. a lighthouse on a rocky island under a stormy sky"
          onKeyDown={(e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) run(() => ops.generateTextImage(prompt)); }} />
        <ActionButton className="primary" disabled={!prompt.trim()} onClick={() => ops.generateTextImage(prompt)}>Generate image (model_1)</ActionButton>
      </div>

      {selected && <ImageEditor key={selected.id} img={selected} />}

      <div className="gallery-head">
        <h3>Library <span className="muted">{images.length}</span></h3>
        <div className="seg small">
          {FILTERS.map((f) => <button key={f.key} className={filter === f.key ? 'on' : ''} onClick={() => setFilter(f.key)}>{f.label}</button>)}
        </div>
      </div>
      <div className="gallery">
        {shown.map((img) => (
          <figure key={img.id} className={img.id === selectedId ? 'on' : ''} onClick={() => setState(() => ({ selectedImageId: img.id }))}>
            <Svg svg={img.svg} className="thumb" title={img.title} />
            <figcaption><Tag>{img.designId}</Tag><span>{img.title}</span></figcaption>
          </figure>
        ))}
        {!shown.length && <p className="hint">No images yet.</p>}
      </div>
    </section>
  );
}

function ImageEditor({ img }: { img: ImageAsset }) {
  const [region, setRegion] = useState<Rect01 | null>(null);
  const [style, setStyle] = useState('');
  const [layers, setLayers] = useState(3);
  const [height, setHeight] = useState(1.5);
  const scenePoint = useStore((s) => s.scenePoint);
  const pickMode = useStore((s) => s.pickMode);
  const parent = useStore((s) => s.images.find((i) => i.id === img.parentId));
  const isText = img.kind === 'text_image';
  const canPlace = img.kind === 'view_image';

  const pick = () => setState(() => ({ pickMode: true, scenePoint: null }));

  return (
    <div className="editor">
      <div className="editor-head">
        <div>
          <Tag>{img.designId}</Tag> <strong>{img.title}</strong>
          <div className="muted small">{KIND_LABEL[img.kind]}{img.prompt ? ` · “${img.prompt}”` : ''}{parent ? ` · from ${parent.designId}` : ''}</div>
        </div>
        <div className="row small">
          {img.recipe && <ActionButton onClick={() => ops.regenerate(img)} title="run the same generative step again">↻ Regenerate</ActionButton>}
          <a className="btn" href={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(img.svg)}`} download={`${img.designId}.svg`}>⇩ SVG</a>
          <button onClick={() => ops.deleteImage(img.id)}>Delete</button>
        </div>
      </div>

      <RegionSelect svg={img.svg} region={region} setRegion={setRegion} enabled={isText} />
      {isText && <p className="hint small">Drag on the image to select a region <Tag>region / inpaint_region</Tag>.</p>}

      {isText && (
        <div className="ops">
          <h4>Edit <span className="muted">model ops on text_image</span></h4>
          <div className="row wrap">
            <ActionButton disabled={!region} onClick={() => ops.inpaint(img.id, region!)} title="P10 [model_1 modify]~">Inpaint region</ActionButton>
            <ActionButton onClick={() => ops.outpaint(img.id)} title="P11 [model_4 expand]~">Outpaint</ActionButton>
            <ActionButton onClick={() => ops.variation(img.id)} title="P12 [model_2 modify]~">Variation</ActionButton>
            <ActionButton onClick={() => ops.toSketch(img.id)} title="P14 [model_7 translate]~">To sketch</ActionButton>
            <ActionButton onClick={() => ops.contours(img.id)} title="P15 [model_8 extract]">Contours</ActionButton>
          </div>
          <div className="row">
            <input className="grow" placeholder="Style, e.g. watercolor, ukiyo-e, pixel art" value={style} onChange={(e) => setStyle(e.target.value)} />
            <ActionButton disabled={!style.trim()} onClick={() => ops.restyle(img.id, style)} title="P13 [model_1 modify]~">Restyle</ActionButton>
          </div>
          <div className="row">
            <label className="inline">layers <Tag>layer_count</Tag>
              <input type="range" min={2} max={6} value={layers} onChange={(e) => setLayers(Number(e.target.value))} /> {layers}</label>
            <ActionButton onClick={async () => { const n = await ops.depthLayers(img.id, layers); toast(`${n} depth layers added (Layers tab)`); }} title="P17 [model_5 extract] + [tool assign]">Split into depth layers</ActionButton>
          </div>
          <h4>Segments <span className="muted">model_3</span></h4>
          <div className="row wrap">
            <ActionButton disabled={!region} onClick={async () => { const n = await ops.extractAssets(img.id, region!); toast(`${n} asset(s) extracted (Assets tab)`); }} title="P9">Extract asset from region</ActionButton>
            <button disabled={!region} onClick={pick} title="P8 [human select] segment_target">{pickMode ? 'Click in 3D…' : scenePoint ? 'Re-pick target in 3D' : 'Pick target in 3D'}</button>
            <label className="inline">height <input type="number" step={0.1} min={0.1} value={height} onChange={(e) => setHeight(Number(e.target.value) || 1)} /></label>
            <ActionButton disabled={!region || !scenePoint} onClick={() => ops.placeRegionInScene(img.id, region!, getState().scenePoint!, height)} title="P8">Place region in scene</ActionButton>
          </div>
        </div>
      )}

      {img.kind === 'sketch_image' && (
        <div className="ops">
          <h4>Lift into 3D <span className="muted">P7</span></h4>
          <p className="hint small">Groups the canvas strokes, finds the image segment matching each group (model_3) and places them on the canvas, replacing the strokes.</p>
          <ActionButton className="primary" onClick={async () => { const n = await ops.liftSketchImage(img.id); toast(`${n} segment(s) placed on the canvas`); }}>Lift sketch image into the scene</ActionButton>
        </div>
      )}

      {canPlace && (
        <div className="ops">
          <h4>Place in scene <span className="muted">P6</span></h4>
          <div className="row wrap">
            <button onClick={pick}>{pickMode ? 'Click in 3D…' : scenePoint ? 'Re-pick target' : 'Pick target in 3D'} <Tag>image_target</Tag></button>
            <label className="inline">height <input type="number" step={0.1} min={0.1} value={height} onChange={(e) => setHeight(Number(e.target.value) || 1)} /></label>
            <ActionButton className="primary" disabled={!scenePoint} onClick={() => ops.placeImageAtPoint(img.id, getState().scenePoint!, height)}>Place view image</ActionButton>
          </div>
        </div>
      )}
    </div>
  );
}

function RegionSelect({ svg, region, setRegion, enabled }: { svg: string; region: Rect01 | null; setRegion: (r: Rect01 | null) => void; enabled: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const start = useRef<[number, number] | null>(null);
  const [drag, setDrag] = useState<Rect01 | null>(null);
  useEffect(() => setDrag(null), [svg]);
  const pos = (e: React.PointerEvent): [number, number] => {
    const r = ref.current!.getBoundingClientRect();
    return [Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), Math.min(1, Math.max(0, (e.clientY - r.top) / r.height))];
  };
  const toRect = (a: [number, number], b: [number, number]): Rect01 => ({ x: Math.min(a[0], b[0]), y: Math.min(a[1], b[1]), w: Math.abs(a[0] - b[0]), h: Math.abs(a[1] - b[1]) });
  const r = drag ?? region;
  return (
    <div className="region" ref={ref}
      onPointerDown={(e) => { if (!enabled) return; (e.target as HTMLElement).setPointerCapture(e.pointerId); start.current = pos(e); setDrag(toRect(start.current, start.current)); }}
      onPointerMove={(e) => { if (start.current) setDrag(toRect(start.current, pos(e))); }}
      onPointerUp={(e) => {
        if (!start.current) return;
        const rect = toRect(start.current, pos(e));
        start.current = null; setDrag(null);
        setRegion(rect.w > 0.02 && rect.h > 0.02 ? rect : null);
      }}>
      <Svg svg={svg} className="big" />
      {r && <div className="sel" style={{ left: `${r.x * 100}%`, top: `${r.y * 100}%`, width: `${r.w * 100}%`, height: `${r.h * 100}%` }} />}
    </div>
  );
}
