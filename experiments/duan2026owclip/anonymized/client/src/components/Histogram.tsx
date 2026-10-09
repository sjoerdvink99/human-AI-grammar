/** r19 — histogram of relevance scores (r18) with the r20 thresholds drawn on it. Click to set a threshold. */
export default function Histogram({
  bins,
  posMin,
  negMax,
  onSet,
}: {
  bins: { x0: number; x1: number; count: number }[];
  posMin: number;
  negMax: number;
  onSet: (which: "posMin" | "negMax", v: number) => void;
}) {
  const W = 560, H = 160, P = 28;
  const max = Math.max(1, ...bins.map((b) => b.count));
  const x = (v: number) => P + v * (W - 2 * P);
  const y = (n: number) => H - P - (n / max) * (H - 2 * P);
  const handleClick = (e: React.MouseEvent<SVGSVGElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const v = Math.min(1, Math.max(0, ((e.clientX - r.left) * (W / r.width) - P) / (W - 2 * P)));
    const rounded = Math.round(v * 100) / 100;
    onSet(Math.abs(rounded - posMin) < Math.abs(rounded - negMax) ? "posMin" : "negMax", rounded);
  };
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="hist" onClick={handleClick}>
      <rect x={x(0)} y={P / 2} width={x(negMax) - x(0)} height={H - 1.5 * P} fill="#fee2e2" />
      <rect x={x(posMin)} y={P / 2} width={x(1) - x(posMin)} height={H - 1.5 * P} fill="#dcfce7" />
      {bins.map((b, i) => (
        <rect key={i} x={x(b.x0) + 1} y={y(b.count)} width={x(b.x1) - x(b.x0) - 2} height={H - P - y(b.count)} fill="#64748b">
          <title>{`${b.x0.toFixed(2)}–${b.x1.toFixed(2)}: ${b.count}`}</title>
        </rect>
      ))}
      <line x1={x(negMax)} x2={x(negMax)} y1={P / 2} y2={H - P} stroke="#dc2626" strokeWidth={2} />
      <line x1={x(posMin)} x2={x(posMin)} y1={P / 2} y2={H - P} stroke="#16a34a" strokeWidth={2} />
      <line x1={P} x2={W - P} y1={H - P} y2={H - P} stroke="#94a3b8" />
      {[0, 0.25, 0.5, 0.75, 1].map((t) => (
        <text key={t} x={x(t)} y={H - P + 14} fontSize={10} textAnchor="middle" fill="#475569">
          {t}
        </text>
      ))}
      <text x={x(negMax) - 4} y={P / 2 + 10} fontSize={10} textAnchor="end" fill="#dc2626">negatives ≤ {negMax}</text>
      <text x={x(posMin) + 4} y={P / 2 + 10} fontSize={10} fill="#16a34a">positives ≥ {posMin}</text>
      <text x={W / 2} y={H - 2} fontSize={10} textAnchor="middle" fill="#475569">relevance to concept (model_2)</text>
    </svg>
  );
}
