import type { ReactNode } from 'react';
import { useStore } from '../store';
import type { Association } from '../types';

/** Loading + error state for a generative (`~`) or model step. */
export function Status({ k }: { k: string }) {
  const busy = useStore((s) => s.busy[k]);
  const error = useStore((s) => s.errors[k]);
  if (busy) return <div className="status busy"><span className="spinner" /> {busy}</div>;
  if (error) return <div className="status error">⚠ {error}</div>;
  return null;
}

export const useBusy = (k: string) => useStore((s) => !!s.busy[k]);

export function Segmented<T extends string>({ value, options, onChange }: { value: T; options: readonly T[]; onChange: (v: T) => void }) {
  return (
    <div className="segmented">
      {options.map((o) => (
        <button key={o} type="button" className={o === value ? 'on' : ''} onClick={() => onChange(o)}>{o}</button>
      ))}
    </div>
  );
}

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return <label className="field"><span>{label}</span>{children}</label>;
}

export function AssocCard({ a, selected, dim, onClick }: { a: Association; selected?: boolean; dim?: boolean; onClick?: () => void }) {
  return (
    <button type="button" className={`card assoc ${selected ? 'selected' : ''} ${dim ? 'dim' : ''}`} onClick={onClick} disabled={!onClick}>
      <div className="assoc-head">
        <strong>{a.concept}</strong>
        <span className={`tag basis-${a.basis}`}>{a.basis}</span>
      </div>
      <p>{a.rationale}</p>
      {a.score !== undefined && (
        <div className="score" title={a.reason}>
          <div className="bar"><div style={{ width: `${a.score * 10}%` }} /></div>
          <span>{a.score.toFixed(1)}</span>
        </div>
      )}
      {a.reason && <p className="reason">{a.reason}</p>}
    </button>
  );
}

/** description_embeddings shown as positions: 2-D projection (top-2 principal axes by power iteration). */
export function EmbeddingScatter({ vectors, chosen, labels }: { vectors: number[][]; chosen: number[]; labels?: string[] }) {
  if (vectors.length < 2) return null;
  const dim = vectors[0].length;
  const mean = Array.from({ length: dim }, (_, d) => vectors.reduce((s, v) => s + v[d], 0) / vectors.length);
  const X = vectors.map((v) => v.map((x, d) => x - mean[d]));
  const pc = (deflate?: number[]) => {
    let w = Array.from({ length: dim }, (_, i) => Math.cos(i + 1));
    for (let it = 0; it < 50; it++) {
      const nw = new Array(dim).fill(0);
      for (const x of X) {
        let xx = x;
        if (deflate) { const p = x.reduce((s, v, i) => s + v * deflate[i], 0); xx = x.map((v, i) => v - p * deflate[i]); }
        const p = xx.reduce((s, v, i) => s + v * w[i], 0);
        xx.forEach((v, i) => (nw[i] += p * v));
      }
      const n = Math.hypot(...nw) || 1;
      w = nw.map((v) => v / n);
    }
    return w;
  };
  const a = pc();
  const b = pc(a);
  const pts = X.map((x) => [x.reduce((s, v, i) => s + v * a[i], 0), x.reduce((s, v, i) => s + v * b[i], 0)]);
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  const sx = (v: number) => 14 + ((v - Math.min(...xs)) / (Math.max(...xs) - Math.min(...xs) || 1)) * 172;
  const sy = (v: number) => 14 + ((v - Math.min(...ys)) / (Math.max(...ys) - Math.min(...ys) || 1)) * 92;
  return (
    <svg className="scatter" viewBox="0 0 200 120" width={200} height={120}>
      <rect width={200} height={120} rx={6} />
      {pts.map((p, i) => (
        <g key={i}>
          <circle cx={sx(p[0])} cy={sy(p[1])} r={chosen.includes(i) ? 6 : 4} className={chosen.includes(i) ? 'chosen' : ''}>
            <title>{labels?.[i]}</title>
          </circle>
          {chosen.includes(i) && <text x={sx(p[0]) + 8} y={sy(p[1]) + 4}>{chosen.indexOf(i) + 1}</text>}
        </g>
      ))}
    </svg>
  );
}
