import type { ColorScale } from '../colors.ts';

export function Legend({ scale, format }: { scale: ColorScale; format?: (v: string | number) => string }) {
  const f = format ?? ((v: string | number) => String(v));
  if (scale.kind === 'sequential') {
    const [lo, hi] = scale.domain as number[];
    const stops = Array.from({ length: 11 }, (_, i) => lo + ((hi - lo) * i) / 10);
    return (
      <div>
        <div className="legend-title">{scale.label}</div>
        <div className="legend-gradient" style={{ background: `linear-gradient(to right, ${stops.map((s) => scale.color(s)).join(',')})` }} />
        <div className="legend-range">
          <span>{lo.toFixed(2)}</span>
          <span>{hi.toFixed(2)}</span>
        </div>
      </div>
    );
  }
  return (
    <div>
      <div className="legend-title">{scale.label}</div>
      {scale.domain.map((d) => (
        <div key={String(d)} className="legend-item">
          <span className="swatch" style={{ background: scale.color(d) }} />
          {f(d)}
        </div>
      ))}
    </div>
  );
}
