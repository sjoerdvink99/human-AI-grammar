import { Params, SHAPES } from "../../shared/types.ts";

interface Props {
  params: Params;
  previous?: Params | null;
  onHover: (i: number | null) => void;
}

/** r3 shown as numbers: a swatch, shape, position, size bar and opacity bar per primitive. */
export function ParamsPanel({ params, previous, onHover }: Props) {
  const maxSize = Math.max(...params.primitives.map((p) => p[3] * p[4]), 1);
  const delta = previous ? params.primitives.length - previous.primitives.length : 0;
  return (
    <div className="params">
      <div className="params-head">
        <strong>r3 · parameters</strong>
        <span>
          {params.primitives.length} primitives × 10 numbers
          {previous && delta !== 0 && <em> ({delta > 0 ? "+" : ""}{delta} vs previous)</em>}
        </span>
        <span className="swatch" title="background" style={{ background: `rgb(${params.background.join(",")})` }} />
      </div>
      <div className="params-cols">
        <span>#</span><span>shape</span><span>centre</span><span>area</span><span>opacity</span>
      </div>
      <div className="params-list">
        {params.primitives.map((p, i) => (
          <div key={i} className="params-row" onMouseEnter={() => onHover(i)} onMouseLeave={() => onHover(null)}>
            <span className="idx">{i + 1}</span>
            <span className="shape">
              <span className="swatch" style={{ background: `rgb(${p[6]},${p[7]},${p[8]})` }} />
              {SHAPES[p[0]]}
            </span>
            <span className="num">{Math.round(p[1])},{Math.round(p[2])}</span>
            <span className="bar"><span style={{ width: `${Math.sqrt((p[3] * p[4]) / maxSize) * 100}%` }} /></span>
            <span className="bar alpha"><span style={{ width: `${p[9] * 100}%` }} /></span>
          </div>
        ))}
      </div>
    </div>
  );
}
