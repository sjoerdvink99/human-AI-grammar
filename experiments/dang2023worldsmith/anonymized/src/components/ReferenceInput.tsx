// [human generate] of a visual (r5): draw a sketch on a pad (stored as SVG strokes) or upload an image.
import { useRef, useState } from 'react';
import type { Visual } from '../../shared/types.ts';
import { SIZE, sanitizeSvg } from '../../shared/svg.ts';
import { uid } from '../util.ts';
import { VisualImg } from './VisualImg.tsx';

interface Stroke {
  color: string;
  width: number;
  pts: [number, number][];
}

const COLORS = ['#111111', '#e4572e', '#2e86de', '#76b041', '#ffc914', '#8e6cef', '#8b5a2b', '#ffffff'];

function strokesToSvg(strokes: Stroke[], bg: string): string {
  const paths = strokes
    .filter((s) => s.pts.length)
    .map((s) => {
      const d = s.pts.map((p, i) => `${i ? 'L' : 'M'}${p[0].toFixed(1)} ${p[1].toFixed(1)}`).join(' ');
      return `<path d="${d}" fill="none" stroke="${s.color}" stroke-width="${s.width}" stroke-linecap="round" stroke-linejoin="round"/>`;
    })
    .join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${SIZE} ${SIZE}" width="${SIZE}" height="${SIZE}"><rect width="${SIZE}" height="${SIZE}" fill="${bg}"/>${paths}</svg>`;
}

export function ReferenceInput({ value, onChange, size = 320 }: { value: Visual | null; onChange: (v: Visual | null) => void; size?: number }) {
  const [mode, setMode] = useState<'sketch' | 'upload'>(value?.kind === 'raster' ? 'upload' : 'sketch');
  const [strokes, setStrokes] = useState<Stroke[]>([]);
  const [color, setColor] = useState(COLORS[0]);
  const [width, setWidth] = useState(6);
  const [uploadErr, setUploadErr] = useState('');
  const drawing = useRef(false);
  const ref = useRef<SVGSVGElement>(null);
  const scale = SIZE / size;

  const live = useRef<Stroke[]>([]);
  const commit = (next: Stroke[]) => {
    live.current = next;
    setStrokes(next);
    onChange(next.length ? { id: uid(), kind: 'svg', svg: strokesToSvg(next, '#ffffff'), label: 'sketch' } : null);
  };

  const pt = (e: React.PointerEvent): [number, number] => {
    const r = ref.current!.getBoundingClientRect();
    return [(e.clientX - r.left) * scale, (e.clientY - r.top) * scale];
  };

  const onFile = async (f: File) => {
    setUploadErr('');
    try {
      if (f.type === 'image/svg+xml') {
        const svg = sanitizeSvg(await f.text());
        onChange({ id: uid(), kind: 'svg', svg, label: f.name });
      } else if (/^image\/(png|jpe?g|webp|gif)$/.test(f.type)) {
        if (f.size > 8 * 1024 * 1024) throw new Error('Image larger than 8 MB');
        const dataUrl = await new Promise<string>((res, rej) => {
          const r = new FileReader();
          r.onload = () => res(String(r.result));
          r.onerror = () => rej(r.error);
          r.readAsDataURL(f);
        });
        onChange({ id: uid(), kind: 'raster', dataUrl, label: f.name });
      } else throw new Error('Use PNG, JPEG, WebP, GIF or SVG');
    } catch (e) {
      setUploadErr((e as Error).message);
    }
  };

  return (
    <div className="refinput">
      <div className="seg">
        <button className={mode === 'sketch' ? 'on' : ''} onClick={() => setMode('sketch')}>Sketch</button>
        <button className={mode === 'upload' ? 'on' : ''} onClick={() => setMode('upload')}>Upload</button>
      </div>
      {mode === 'sketch' ? (
        <>
          <svg
            ref={ref}
            className="sketchpad"
            width={size}
            height={size}
            viewBox={`0 0 ${SIZE} ${SIZE}`}
            onPointerDown={(e) => {
              drawing.current = true;
              (e.target as Element).setPointerCapture?.(e.pointerId);
              live.current = [...live.current, { color, width, pts: [pt(e)] }];
              setStrokes(live.current);
            }}
            onPointerMove={(e) => {
              if (!drawing.current) return;
              const p = pt(e);
              const s = live.current;
              const last = s[s.length - 1];
              live.current = [...s.slice(0, -1), { ...last, pts: [...last.pts, p] }];
              setStrokes(live.current);
            }}
            onPointerUp={() => {
              if (!drawing.current) return;
              drawing.current = false;
              commit(live.current);
            }}
          >
            <rect width={SIZE} height={SIZE} fill="#fff" />
            {strokes.map((s, i) => (
              <polyline key={i} points={s.pts.map((p) => p.join(',')).join(' ')} fill="none" stroke={s.color} strokeWidth={s.width} strokeLinecap="round" strokeLinejoin="round" />
            ))}
          </svg>
          <div className="row wrap">
            {COLORS.map((c) => (
              <button key={c} className={`swatch ${c === color ? 'on' : ''}`} style={{ background: c }} onClick={() => setColor(c)} title={c} />
            ))}
            <input type="range" min={2} max={30} value={width} onChange={(e) => setWidth(Number(e.target.value))} title="brush size" />
            <button className="small" onClick={() => commit(strokes.slice(0, -1))} disabled={!strokes.length}>Undo</button>
            <button className="small" onClick={() => commit([])} disabled={!strokes.length}>Clear</button>
          </div>
        </>
      ) : (
        <div className="upload">
          <input type="file" accept="image/png,image/jpeg,image/webp,image/gif,image/svg+xml" onChange={(e) => e.target.files?.[0] && onFile(e.target.files[0])} />
          {uploadErr && <div className="err">{uploadErr}</div>}
          {value && <VisualImg visual={value} size={size} />}
        </div>
      )}
    </div>
  );
}
