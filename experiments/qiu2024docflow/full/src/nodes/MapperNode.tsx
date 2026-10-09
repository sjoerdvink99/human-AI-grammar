// process 7: map_layout → scatterplot → [human select] lasso → selected_documents (output port → linked explorer)
import type { NodeProps } from '@xyflow/react';
import { useMemo, useRef, useState } from 'react';
import { runMapper } from '../actions';
import { NodeShell } from '../components/NodeShell';
import { inPolygon, isStale, titleField } from '../pipeline';
import { useStore } from '../store';
import type { MapperResult, MapperSettings, PNode } from '../types';
import { useIO } from './hooks';

const S = 360, PAD = 10;

export function MapperNode({ id, data }: NodeProps<PNode>) {
  const { g, input, output } = useIO(id);
  const update = useStore((s) => s.updateSettings);
  const s = data.settings as MapperSettings;
  const r = data.result as MapperResult | undefined;
  const svg = useRef<SVGSVGElement>(null);
  const [drawing, setDrawing] = useState<[number, number][] | null>(null);
  const [hover, setHover] = useState<string | null>(null);
  const tf = titleField(g.corpus);
  const byId = useMemo(() => new Map(g.corpus?.rows.map((x) => [x.__id, x]) ?? []), [g.corpus]);
  const selected = useMemo(() => new Set(s.lasso ? output?.ids : []), [s.lasso, output]);
  const pts = useMemo(() => (input?.ids ?? []).filter((d) => r?.layout[d]).map((d) => ({ id: d, p: r!.layout[d] })), [input, r]);
  const px = (v: number) => PAD + v * (S - 2 * PAD);

  const local = (e: React.PointerEvent): [number, number] => {
    const b = svg.current!.getBoundingClientRect();
    const x = ((e.clientX - b.left) / b.width) * S, y = ((e.clientY - b.top) / b.height) * S;
    return [(x - PAD) / (S - 2 * PAD), (y - PAD) / (S - 2 * PAD)];
  };
  const toPath = (poly: [number, number][]) => poly.map(([x, y], i) => `${i ? 'L' : 'M'}${px(x)},${px(y)}`).join('') + 'Z';

  return (
    <NodeShell id={id} type="mapper" label={data.label} run={data.run} input output outputCount={output?.ids.length ?? null}
      width={400} stale={isStale(input, r?.candidateIds)}>
      <div className="row nodrag">
        <button className="btn" disabled={!input || data.run.status === 'running'} onClick={() => runMapper(id).catch(() => {})}>
          {r ? 'Recompute map' : 'Map documents'}
        </button>
        {s.lasso && <button className="btn secondary" onClick={() => update(id, { lasso: null })}>Clear lasso</button>}
        <span className="muted">{r ? (s.lasso ? `${output?.ids.length} selected` : 'drag to lasso points') : 'UMAP of document embeddings'}</span>
      </div>
      {r && (
        <div className="scatter nodrag">
          <svg
            ref={svg} viewBox={`0 0 ${S} ${S}`} width="100%"
            onPointerDown={(e) => { (e.target as Element).setPointerCapture?.(e.pointerId); setDrawing([local(e)]); }}
            onPointerMove={(e) => drawing && setDrawing([...drawing, local(e)])}
            onPointerUp={() => {
              if (drawing && drawing.length > 3) update(id, { lasso: drawing });
              else if (drawing) update(id, { lasso: null });
              setDrawing(null);
            }}
          >
            <rect x={0} y={0} width={S} height={S} className="scatter-bg" />
            {pts.map(({ id: d, p }) => {
              const sel = drawing ? inPolygon(p, drawing) : selected.has(d);
              return (
                <circle key={d} cx={px(p[0])} cy={px(p[1])} r={sel ? 4.5 : 3.5}
                  className={`pt ${sel ? 'sel' : ''} ${s.lasso && !sel ? 'dim' : ''}`}
                  onPointerEnter={() => setHover(d)} onPointerLeave={() => setHover(null)} />
              );
            })}
            {s.lasso && !drawing && <path d={toPath(s.lasso)} className="lasso" />}
            {drawing && <path d={toPath(drawing)} className="lasso drawing" />}
          </svg>
          <div className="hover-tip">{hover ? `${hover} · ${byId.get(hover)?.[tf] ?? ''}` : ' '}</div>
        </div>
      )}
      <div className="muted small">Connect the output to a Document Explorer to inspect the lassoed documents.</div>
    </NodeShell>
  );
}
