// Process 1 [human compose]: add and edit text, shapes, and uploaded images on the board.
// Also the inspector for a selected image: open refine (process 10), describe (process 14), regenerate.
import type { Board, BoardElement, ImageElement } from '../types.ts';
import { newId } from '../tools.ts';

interface Props {
  board: Board;
  selected: BoardElement | undefined;
  commit: (b: Board | ((b: Board) => Board), label: string) => void;
  onSelect: (id: string | null) => void;
  onRefine: (el: ImageElement) => void;
  onDescribe: (el: ImageElement) => void;
  onRegenerate: (el: ImageElement) => void;
  describing: boolean;
}

export function ComposePanel({ board, selected, commit, onSelect, onRefine, onDescribe, onRegenerate, describing }: Props) {
  const add = (el: BoardElement) => { commit((b) => ({ ...b, elements: [...b.elements, el] }), 'compose (r1_2)'); onSelect(el.id); };
  const patch = (p: Partial<BoardElement>) => selected && commit((b) => ({ ...b, elements: b.elements.map((e) => (e.id === selected.id ? ({ ...e, ...p } as BoardElement) : e)) }), 'edit element');
  const cx = board.width / 2 - 150, cy = board.height / 2 - 60;

  const upload = (file: File) => {
    const reader = new FileReader();
    reader.onload = () => {
      const url = String(reader.result);
      const isSvg = file.type === 'image/svg+xml';
      const img = new Image();
      img.onload = () => {
        const s = Math.min(1, 400 / Math.max(img.width || 400, img.height || 400));
        add({ id: newId('img'), kind: 'image', origin: 'upload', format: isSvg ? 'svg' : 'raster', versions: [isSvg ? atob(url.split(',')[1]) : url], current: 0,
          x: 60, y: 60, w: Math.round((img.width || 400) * s), h: Math.round((img.height || 300) * s) });
      };
      img.src = url;
    };
    reader.readAsDataURL(file);
  };

  return (
    <section className="panel">
      <h3>Compose <span className="muted">(process 1)</span></h3>
      <div className="row wrap">
        <button onClick={() => add({ id: newId('txt'), kind: 'text', text: 'Headline', color: '#1f2937', fontSize: 56, x: cx, y: cy, w: 320, h: 70 })}>+ Text</button>
        <button onClick={() => add({ id: newId('shp'), kind: 'shape', shape: 'rect', fill: '#93c5fd', x: cx, y: cy, w: 240, h: 160 })}>+ Rectangle</button>
        <button onClick={() => add({ id: newId('shp'), kind: 'shape', shape: 'ellipse', fill: '#fca5a5', x: cx, y: cy, w: 180, h: 180 })}>+ Ellipse</button>
        <label className="button">Upload image<input type="file" accept="image/*" hidden onChange={(e) => e.target.files?.[0] && upload(e.target.files[0])} /></label>
      </div>
      <div className="row">
        <label>Board colour <input type="color" value={board.background} onChange={(e) => commit((b) => ({ ...b, background: e.target.value }), 'board colour')} /></label>
      </div>
      {!selected && <p className="muted">Click an element on the board to edit it. Drag to move, use the blue corner to resize.</p>}
      {selected && (
        <div className="inspector">
          <h4>Selected {selected.kind}</h4>
          {selected.kind === 'text' && (<>
            <textarea rows={3} value={selected.text} onChange={(e) => patch({ text: e.target.value })} />
            <div className="row">
              <label>Size <input type="number" min={8} max={200} value={selected.fontSize} onChange={(e) => patch({ fontSize: +e.target.value })} /></label>
              <label>Colour <input type="color" value={selected.color} onChange={(e) => patch({ color: e.target.value })} /></label>
            </div>
          </>)}
          {selected.kind === 'shape' && (
            <label>Fill <input type="color" value={selected.fill} onChange={(e) => patch({ fill: e.target.value })} /></label>
          )}
          {selected.kind === 'image' && (<>
            {selected.prompt && <p className="muted small">Prompt: {selected.prompt}</p>}
            <p className="muted small">Origin: {selected.origin} · version {selected.current + 1}/{selected.versions.length}</p>
            {selected.format === 'svg' && (
              <div className="row wrap">
                <button onClick={() => onRefine(selected)}>Refine by drawing…</button>
                <button onClick={() => onDescribe(selected)} disabled={describing}>{describing ? 'Describing…' : 'Describe'}</button>
                {selected.prompt && <button onClick={() => onRegenerate(selected)}>Regenerate</button>}
              </div>
            )}
            {selected.versions.length > 1 && (
              <div className="row">
                <button disabled={selected.current === 0} onClick={() => patch({ current: selected.current - 1 } as Partial<ImageElement>)}>◀ older</button>
                <button disabled={selected.current === selected.versions.length - 1} onClick={() => patch({ current: selected.current + 1 } as Partial<ImageElement>)}>newer ▶</button>
              </div>
            )}
            {selected.caption && <blockquote className="caption">{selected.caption} <span className="muted">(r51, model_3)</span></blockquote>}
          </>)}
          <div className="row">
            <button onClick={() => commit((b) => ({ ...b, elements: [...b.elements.filter((e) => e.id !== selected.id), selected] }), 'bring to front')}>Bring to front</button>
            <button className="danger" onClick={() => { commit((b) => ({ ...b, elements: b.elements.filter((e) => e.id !== selected.id) }), 'delete element'); onSelect(null); }}>Delete</button>
          </div>
        </div>
      )}
    </section>
  );
}
