import { useEffect, useRef } from 'react';
import type { ExportChoice, GeneratorInfo, Round } from '../state/types';
import { EXPORT_CHOICES } from '../tools/export';

/** (generator: artifact numeric) shown as values and a loss curve rather than raw weights. */
export function GeneratorPanel({ info, backend }: { info: GeneratorInfo | null; backend: string }) {
  if (!info) {
    return (
      <section className="panel">
        <h3>Generator</h3>
        <p className="muted">Not trained yet. Backend: {backend}</p>
      </section>
    );
  }
  const hist = info.lossHistory;
  const last = hist.length ? hist[hist.length - 1] : NaN;
  return (
    <section className="panel">
      <h3>
        Generator <span className="badge">v{info.version}</span>
      </h3>
      <dl className="stats">
        <dt>Parameters</dt>
        <dd>{info.parameters.toLocaleString()}</dd>
        <dt>Iterations trained</dt>
        <dd>{info.iterations.toLocaleString()}</dd>
        <dt>Last loss</dt>
        <dd>{Number.isFinite(last) ? last.toExponential(2) : '—'}</dd>
        <dt>Backend</dt>
        <dd>{backend}</dd>
      </dl>
      <LossChart history={hist} />
    </section>
  );
}

export function LossChart({ history }: { history: number[] }) {
  const W = 240, H = 64;
  if (history.length < 2) return null;
  const n = Math.min(history.length, W);
  const pts: number[] = [];
  for (let i = 0; i < n; i++) {
    const a = Math.floor((i * history.length) / n);
    const b = Math.max(a + 1, Math.floor(((i + 1) * history.length) / n));
    let s = 0;
    for (let k = a; k < b; k++) s += history[k];
    pts.push(Math.log10(Math.max(1e-6, s / (b - a))));
  }
  const lo = Math.min(...pts), hi = Math.max(...pts);
  const y = (v: number) => H - 4 - ((v - lo) / Math.max(1e-9, hi - lo)) * (H - 8);
  const d = pts.map((v, i) => `${i ? 'L' : 'M'}${((i / (n - 1)) * W).toFixed(1)},${y(v).toFixed(1)}`).join('');
  return (
    <svg className="loss" viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Training loss over iterations (log scale)">
      <path d={d} fill="none" stroke="currentColor" strokeWidth="1.5" />
      <text x="2" y="10">loss (log)</text>
    </svg>
  );
}

function Thumb({ img }: { img: ImageData }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    ref.current?.getContext('2d')!.putImageData(img, 0, 0);
  }, [img]);
  return <canvas ref={ref} width={img.width} height={img.height} className="thumb" />;
}

/** Earlier rounds of the loops, kept for comparison and revert. */
export function RoundsPanel(props: {
  rounds: Round[];
  activeId: number | null;
  disabled: boolean;
  onPeek: (r: Round | null) => void;
  onRevert: (r: Round) => void;
}) {
  return (
    <section className="panel">
      <h3>Rounds</h3>
      {props.rounds.length === 0 && <p className="muted">Each restoration is kept here.</p>}
      <ol className="rounds">
        {props.rounds
          .slice()
          .reverse()
          .map((r) => (
            <li
              key={r.id}
              className={r.id === props.activeId ? 'active' : ''}
              onMouseEnter={() => props.onPeek(r)}
              onMouseLeave={() => props.onPeek(null)}
            >
              <Thumb img={r.restoration} />
              <div>
                <strong>#{r.id}</strong> {r.origin}
                <div className="muted small">
                  generator v{r.generatorVersion} · {r.iterationsThisRound} it · loss {r.finalLoss.toExponential(1)}
                </div>
                {r.id !== props.activeId && (
                  <button className="link" disabled={props.disabled} onClick={() => props.onRevert(r)}>
                    Revert to this round
                  </button>
                )}
              </div>
            </li>
          ))}
      </ol>
    </section>
  );
}

export function BrushControls(props: {
  brushSize: number;
  setBrushSize: (n: number) => void;
  erase: boolean;
  setErase: (b: boolean) => void;
  color?: string;
  setColor?: (c: string) => void;
  drawLabel: string;
}) {
  return (
    <div className="brush">
      <div className="seg" role="radiogroup">
        <button className={!props.erase ? 'on' : ''} onClick={() => props.setErase(false)}>
          {props.drawLabel}
        </button>
        <button className={props.erase ? 'on' : ''} onClick={() => props.setErase(true)}>
          Erase
        </button>
      </div>
      <label>
        Brush {props.brushSize}px
        <input
          type="range"
          min={2}
          max={40}
          value={props.brushSize}
          onChange={(e) => props.setBrushSize(Number(e.target.value))}
        />
      </label>
      {props.setColor && (
        <label className="color">
          Colour <input type="color" value={props.color} onChange={(e) => props.setColor!(e.target.value)} />
          <span className="muted small">Alt-click the image to pick</span>
        </label>
      )}
    </div>
  );
}

export function IterationsInput(props: { value: number; onChange: (n: number) => void; label: string }) {
  return (
    <label className="iters">
      {props.label}
      <input
        type="number"
        min={10}
        max={5000}
        step={10}
        value={props.value}
        onChange={(e) => props.onChange(Math.max(10, Math.min(5000, Number(e.target.value) || 10)))}
      />
      <span className="seg">
        {[100, 300, 800].map((n) => (
          <button key={n} className={props.value === n ? 'on' : ''} onClick={() => props.onChange(n)}>
            {n}
          </button>
        ))}
      </span>
    </label>
  );
}

export function ExportChoicePicker(props: { value: ExportChoice; onChange: (c: ExportChoice) => void }) {
  return (
    <div className="choices" role="radiogroup">
      {EXPORT_CHOICES.map((c) => (
        <label key={c.value} className={props.value === c.value ? 'on' : ''}>
          <input
            type="radio"
            name="export"
            checked={props.value === c.value}
            onChange={() => props.onChange(c.value)}
          />
          <span>
            <strong>{c.label}</strong>
            <span className="muted small">{c.hint}</span>
          </span>
        </label>
      ))}
    </div>
  );
}
