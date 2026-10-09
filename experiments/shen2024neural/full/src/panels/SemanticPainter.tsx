// P16 [human generate] — paint a semantic_map with colour-coded semantic brushes.
import { useEffect, useRef, useState } from 'react';

export const SEMANTIC_CLASSES: { key: string; name: string; color: string }[] = [
  { key: 's', name: 'sky', color: '#87ceeb' },
  { key: 'c', name: 'cloud', color: '#e8e8f0' },
  { key: 'm', name: 'mountain', color: '#8b7d6b' },
  { key: 'h', name: 'hill', color: '#7caa4b' },
  { key: 't', name: 'tree', color: '#1f6f3a' },
  { key: 'g', name: 'grass', color: '#9acd32' },
  { key: 'w', name: 'water', color: '#1e5fa8' },
  { key: 'b', name: 'building', color: '#b04a3a' },
  { key: 'r', name: 'road', color: '#555555' },
  { key: 'k', name: 'rock', color: '#a0a0a0' },
  { key: 'n', name: 'sand', color: '#e3c58e' },
  { key: 'f', name: 'flowers', color: '#e84fa0' },
  { key: 'x', name: 'snow', color: '#ffffff' },
  { key: 'l', name: 'lamp / light', color: '#ffd400' },
];

const W = 1024;
const H = 768;
const COLS = 32;
const ROWS = 24;

export interface SemanticMap {
  png: string;
  grid: string;
  legend: string;
  cols: number;
  width: number;
  height: number;
}

export function SemanticPainter({ onClose, onSubmit }: { onClose(): void; onSubmit(m: SemanticMap): void }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [cls, setCls] = useState(SEMANTIC_CLASSES[0]);
  const [size, setSize] = useState(60);
  const painting = useRef(false);

  useEffect(() => {
    const ctx = ref.current!.getContext('2d')!;
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, W, H);
  }, []);

  const paint = (e: React.PointerEvent) => {
    if (!painting.current) return;
    const r = ref.current!.getBoundingClientRect();
    const x = ((e.clientX - r.left) / r.width) * W;
    const y = ((e.clientY - r.top) / r.height) * H;
    const ctx = ref.current!.getContext('2d')!;
    ctx.imageSmoothingEnabled = false;
    ctx.fillStyle = cls.color;
    ctx.beginPath();
    ctx.arc(x, y, size / 2, 0, Math.PI * 2);
    ctx.fill();
  };

  const fill = () => {
    const ctx = ref.current!.getContext('2d')!;
    ctx.fillStyle = cls.color;
    ctx.fillRect(0, 0, W, H);
  };

  /** Encode the painting: PNG + coarse majority-label grid + legend. */
  const submit = () => {
    const c = ref.current!;
    const d = c.getContext('2d')!.getImageData(0, 0, W, H).data;
    const rgb = SEMANTIC_CLASSES.map((k) => [parseInt(k.color.slice(1, 3), 16), parseInt(k.color.slice(3, 5), 16), parseInt(k.color.slice(5, 7), 16)]);
    const rows: string[] = [];
    const used = new Set<string>();
    for (let gy = 0; gy < ROWS; gy++) {
      let row = '';
      for (let gx = 0; gx < COLS; gx++) {
        const counts: Record<string, number> = {};
        for (let sy = 0; sy < 4; sy++)
          for (let sx = 0; sx < 4; sx++) {
            const x = Math.floor(((gx + (sx + 0.5) / 4) * W) / COLS);
            const y = Math.floor(((gy + (sy + 0.5) / 4) * H) / ROWS);
            const i = (y * W + x) * 4;
            let best = '.';
            let bd = 30 * 30 * 3;
            rgb.forEach(([r, g, b], k) => {
              const dd = (d[i] - r) ** 2 + (d[i + 1] - g) ** 2 + (d[i + 2] - b) ** 2;
              if (dd < bd) {
                bd = dd;
                best = SEMANTIC_CLASSES[k].key;
              }
            });
            counts[best] = (counts[best] ?? 0) + 1;
          }
        const top = Object.entries(counts).sort((a, b) => b[1] - a[1])[0][0];
        if (top !== '.') used.add(top);
        row += top;
      }
      rows.push(row);
    }
    if (!used.size) return alert('Paint at least one region first.');
    const legend = SEMANTIC_CLASSES.filter((k) => used.has(k.key))
      .map((k) => `${k.key} = ${k.name} (${k.color})`)
      .join('\n');
    onSubmit({ png: c.toDataURL('image/png'), grid: rows.join('\n'), legend, cols: COLS, width: W, height: H });
  };

  return (
    <div className="modal-back" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <header>
          <h2>Semantic painter <small>semantic_map · label spatial</small></h2>
          <button onClick={onClose}>✕</button>
        </header>
        <div className="studio">
          <div className="studio-canvas">
            <canvas
              ref={ref}
              width={W}
              height={H}
              className="paint"
              onPointerDown={(e) => {
                painting.current = true;
                (e.target as HTMLElement).setPointerCapture(e.pointerId);
                paint(e);
              }}
              onPointerMove={paint}
              onPointerUp={() => (painting.current = false)}
            />
          </div>
          <div className="studio-side">
            <h3>Semantic brushes</h3>
            <div className="brushes">
              {SEMANTIC_CLASSES.map((k) => (
                <button key={k.key} className={k === cls ? 'on' : ''} onClick={() => setCls(k)}>
                  <span className="dot" style={{ background: k.color }} /> {k.name}
                </button>
              ))}
            </div>
            <label className="row">
              Brush <input type="range" min={10} max={250} value={size} onChange={(e) => setSize(+e.target.value)} /> {size}px
            </label>
            <div className="row wrap">
              <button onClick={fill}>Fill all with {cls.name}</button>
            </div>
            <button className="primary" onClick={submit}>
              Generate semantic_image
            </button>
            <p className="muted">Black = unlabeled. Tip: fill with sky first, then paint ground and objects.</p>
          </div>
        </div>
      </div>
    </div>
  );
}
