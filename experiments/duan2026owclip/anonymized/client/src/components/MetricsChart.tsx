/** r32 — bar chart of the evaluation metrics r31 (0–1 scale). */
export default function MetricsChart({ metrics }: { metrics: { name: string; value: number }[] }) {
  const rows = metrics.filter((m) => m.value <= 1 && !m.name.includes("examples"));
  const W = 520, rowH = 30, L = 90, R = 50;
  const H = rows.length * rowH + 20;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="metrics">
      {[0, 0.5, 1].map((t) => (
        <g key={t}>
          <line x1={L + t * (W - L - R)} x2={L + t * (W - L - R)} y1={0} y2={H - 16} stroke="#e2e8f0" />
          <text x={L + t * (W - L - R)} y={H - 4} fontSize={10} textAnchor="middle" fill="#64748b">{t}</text>
        </g>
      ))}
      {rows.map((m, i) => (
        <g key={m.name} transform={`translate(0, ${i * rowH + 4})`}>
          <text x={L - 8} y={rowH / 2 + 4} fontSize={12} textAnchor="end" fill="#0f172a">{m.name}</text>
          <rect x={L} y={4} width={m.value * (W - L - R)} height={rowH - 10} fill="#2563eb" rx={3} />
          <text x={L + m.value * (W - L - R) + 6} y={rowH / 2 + 4} fontSize={12} fill="#0f172a">{m.value.toFixed(2)}</text>
        </g>
      ))}
    </svg>
  );
}
