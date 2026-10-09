// Small shared UI pieces.
import { useEffect, useRef, type ReactNode } from 'react';
import type { PromptDetails } from './types';

/** Mirrors a live canvas (participant cut-out) into a thumbnail. */
export function LiveThumb({ source, w = 120, h = 90, checker = true }: { source: HTMLCanvasElement; w?: number; h?: number; checker?: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    let raf = 0;
    const ctx = ref.current!.getContext('2d')!;
    const loop = () => {
      ctx.clearRect(0, 0, w, h);
      ctx.drawImage(source, 0, 0, w, h);
      raf = requestAnimationFrame(loop);
    };
    loop();
    return () => cancelAnimationFrame(raf);
  }, [source, w, h]);
  return <canvas ref={ref} width={w} height={h} className={checker ? 'thumb checker' : 'thumb'} />;
}

export function Slider(p: { label: string; value: number; min: number; max: number; step: number; onChange: (v: number) => void; hint?: string }) {
  return (
    <label className="field">
      <span>
        {p.label} <b>{p.value}</b>
      </span>
      <input type="range" min={p.min} max={p.max} step={p.step} value={p.value} onChange={(e) => p.onChange(Number(e.target.value))} />
      {p.hint && <small>{p.hint}</small>}
    </label>
  );
}

export function TextField(p: { label: string; value: string; onChange: (v: string) => void; placeholder?: string; chips?: string[]; multiline?: boolean }) {
  return (
    <label className="field">
      <span>{p.label}</span>
      {p.multiline ? (
        <textarea rows={3} value={p.value} placeholder={p.placeholder} onChange={(e) => p.onChange(e.target.value)} />
      ) : (
        <input type="text" value={p.value} placeholder={p.placeholder} onChange={(e) => p.onChange(e.target.value)} />
      )}
      {p.chips && (
        <div className="chips">
          {p.chips.map((c) => (
            <button type="button" key={c} className={c === p.value ? 'chip on' : 'chip'} onClick={() => p.onChange(c)}>
              {c}
            </button>
          ))}
        </div>
      )}
    </label>
  );
}

export function Choice<T extends string>(p: { label: string; value: T; options: readonly T[]; onChange: (v: T) => void }) {
  return (
    <div className="field">
      <span>{p.label}</span>
      <div className="seg">
        {p.options.map((o) => (
          <button type="button" key={o} className={o === p.value ? 'on' : ''} onClick={() => p.onChange(o)}>
            {o}
          </button>
        ))}
      </div>
    </div>
  );
}

/** Shows a representation together with its design identifier. */
export function Rep({ id, children }: { id: string; children: ReactNode }) {
  return (
    <div className="rep">
      <div className="rep-id">{id}</div>
      {children}
    </div>
  );
}

export function PromptDetailsView({ d }: { d: PromptDetails }) {
  return (
    <dl className="record">
      <dt>setting</dt>
      <dd>{d.setting}</dd>
      <dt>objects</dt>
      <dd>{d.objects.join(', ')}</dd>
      <dt>lighting</dt>
      <dd>{d.lighting}</dd>
      <dt>colors</dt>
      <dd>{d.colors}</dd>
      <dt>style</dt>
      <dd>{d.style}</dd>
      <dt>mood</dt>
      <dd>{d.mood}</dd>
    </dl>
  );
}
