// semantic_controls (P4 translate, P5 specify) and global_controls (P6 translate, P7 specify).
import { useEffect, useRef, useState } from 'react';
import type { GlobalVar, SemanticDimension } from '../types';
import { globalRange } from '../params';

const COMMIT_MS = 250;

function useDebouncedCommit<T>(commit: (v: T) => void) {
  const t = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  return (v: T) => {
    clearTimeout(t.current);
    t.current = setTimeout(() => commit(v), COMMIT_MS);
  };
}

export function SemanticControls({
  map,
  values,
  onCommit,
}: {
  map: SemanticDimension[];
  values: Record<string, number>;
  onCommit: (v: Record<string, number>) => void;
}) {
  const [local, setLocal] = useState(values);
  useEffect(() => setLocal(values), [JSON.stringify(values)]);
  const commit = useDebouncedCommit(onCommit);
  return (
    <div className="controls">
      {map.map((d) => (
        <div className="control" key={d.name} title={d.description}>
          <div className="control-head">
            <b>{d.name}</b>
            <span className="muted small">{(local[d.name] ?? d.default).toFixed(2)}</span>
          </div>
          <div className="slider-row">
            <span className="small muted">{d.lowLabel}</span>
            <input
              type="range"
              min={d.min}
              max={d.max}
              step={d.step}
              value={local[d.name] ?? d.default}
              onChange={(e) => {
                const next = { ...local, [d.name]: Number(e.target.value) };
                setLocal(next);
                commit(next);
              }}
            />
            <span className="small muted">{d.highLabel}</span>
          </div>
          <div className="small muted">{d.description}</div>
        </div>
      ))}
    </div>
  );
}

export function GlobalControls({ vars, onCommit }: { vars: GlobalVar[]; onCommit: (v: Record<string, number>) => void }) {
  const values = Object.fromEntries(vars.map((v) => [v.name, v.value]));
  const [local, setLocal] = useState<Record<string, number>>(values);
  useEffect(() => setLocal(values), [JSON.stringify(values)]);
  const commit = useDebouncedCommit(onCommit);
  // Ranges are fixed when a variable is first seen so sliders do not rescale while dragging.
  const ranges = useRef<Record<string, ReturnType<typeof globalRange>>>({});
  if (vars.length === 0) return <div className="small muted">No top-level numeric variables found in this code.</div>;
  return (
    <div className="controls">
      {vars.map((v) => {
        const r = (ranges.current[v.name] ??= globalRange(v));
        const set = (n: number) => {
          if (!Number.isFinite(n)) return;
          const next = { ...local, [v.name]: v.isInt ? Math.round(n) : n };
          setLocal(next);
          commit(next);
        };
        return (
          <div className="control" key={v.name}>
            <div className="control-head">
              <code>{v.name}</code>
              <input className="num" type="number" step={r.step} value={local[v.name] ?? v.value} onChange={(e) => set(Number(e.target.value))} />
            </div>
            <input type="range" min={r.min} max={r.max} step={r.step} value={local[v.name] ?? v.value} onChange={(e) => set(Number(e.target.value))} />
          </div>
        );
      })}
    </div>
  );
}
