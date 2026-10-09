// Small scaled footprint thumbnail for r3 / r7 items.
export function Footprint({ f, size = 36 }: { f: { width: number; depth: number; shape: "rect" | "round"; color: string }; size?: number }) {
  const s = size / Math.max(f.width, f.depth, 100);
  const w = f.width * s;
  const h = f.depth * s;
  return (
    <svg width={size} height={size} className="fp">
      {f.shape === "round" ? (
        <ellipse cx={size / 2} cy={size / 2} rx={w / 2} ry={h / 2} fill={f.color} stroke="#3b3633" />
      ) : (
        <rect x={(size - w) / 2} y={(size - h) / 2} width={w} height={h} fill={f.color} stroke="#3b3633" rx={1.5} />
      )}
    </svg>
  );
}
