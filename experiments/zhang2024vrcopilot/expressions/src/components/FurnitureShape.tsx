// tool translate: furniture records → visual. Top-down symbol per category, drawn centred at (0,0),
// unrotated; the "front" of each piece faces +y (down).
import type { FurnitureSpec } from '../../shared/schemas';

function shade(hex: string, amt: number): string {
  const n = parseInt(hex.slice(1), 16);
  const ch = (v: number) => Math.max(0, Math.min(255, Math.round(v + amt * 255)));
  const r = ch((n >> 16) & 255), g = ch((n >> 8) & 255), b = ch(n & 255);
  return `#${((r << 16) | (g << 8) | b).toString(16).padStart(6, '0')}`;
}

export function FurnitureShape({ spec, strokeScale = 1 }: { spec: FurnitureSpec; strokeScale?: number }) {
  const { width: w, depth: d, color: c, category, shape } = spec;
  const x0 = -w / 2, y0 = -d / 2;
  const dark = shade(c, -0.25);
  const light = shade(c, 0.18);
  const sw = 1.5 * strokeScale;
  const base = { stroke: dark, strokeWidth: sw };
  const round = shape === 'round';
  const Body = ({ fill = c, inset = 0, r = 4 }: { fill?: string; inset?: number; r?: number }) =>
    round ? (
      <ellipse cx={0} cy={0} rx={w / 2 - inset} ry={d / 2 - inset} fill={fill} {...base} />
    ) : (
      <rect x={x0 + inset} y={y0 + inset} width={w - 2 * inset} height={d - 2 * inset} rx={r} fill={fill} {...base} />
    );

  switch (category) {
    case 'bed': {
      const pw = Math.min(w * 0.4, 70);
      const two = w > 120;
      return (
        <g>
          <rect x={x0} y={y0} width={w} height={d} rx={4} fill={light} {...base} />
          <rect x={x0} y={y0} width={w} height={8} fill={dark} />
          {two ? (
            <>
              <rect x={-w / 4 - pw / 2} y={y0 + 14} width={pw} height={28} rx={6} fill="#fff" {...base} />
              <rect x={w / 4 - pw / 2} y={y0 + 14} width={pw} height={28} rx={6} fill="#fff" {...base} />
            </>
          ) : (
            <rect x={-pw / 2} y={y0 + 14} width={pw} height={28} rx={6} fill="#fff" {...base} />
          )}
          <rect x={x0 + 3} y={y0 + d * 0.38} width={w - 6} height={d * 0.6} rx={4} fill={c} {...base} />
        </g>
      );
    }
    case 'sofa':
    case 'armchair':
    case 'bench': {
      if (category === 'bench') return <Body />;
      const back = Math.min(d * 0.3, 22), arm = Math.min(w * 0.15, 20);
      return (
        <g>
          <rect x={x0} y={y0} width={w} height={d} rx={8} fill={dark} {...base} />
          <rect x={x0 + arm} y={y0 + back} width={w - 2 * arm} height={d - back} rx={4} fill={c} {...base} />
          {category === 'sofa' && w > 150 && (
            <line x1={0} y1={y0 + back} x2={0} y2={y0 + d} stroke={dark} strokeWidth={sw} />
          )}
        </g>
      );
    }
    case 'chair':
    case 'office_chair': {
      const back = Math.min(d * 0.22, 12);
      return (
        <g>
          {category === 'office_chair' ? (
            <ellipse cx={0} cy={back / 2} rx={w / 2 - 2} ry={d / 2 - 2 - back / 2} fill={c} {...base} />
          ) : (
            <rect x={x0 + 2} y={y0 + back} width={w - 4} height={d - back - 2} rx={4} fill={c} {...base} />
          )}
          <rect x={x0} y={y0} width={w} height={back} rx={back / 2} fill={dark} />
        </g>
      );
    }
    case 'dining_table':
    case 'coffee_table':
    case 'side_table':
    case 'nightstand':
      return (
        <g>
          <Body />
          <Body fill="none" inset={Math.min(w, d) * 0.12} />
        </g>
      );
    case 'desk':
      return (
        <g>
          <Body />
          <rect x={-w * 0.2} y={y0 + 6} width={w * 0.4} height={4} fill={dark} />
        </g>
      );
    case 'wardrobe':
    case 'dresser':
    case 'cabinet':
      return (
        <g>
          <Body r={2} />
          <line x1={0} y1={y0} x2={0} y2={y0 + d} stroke={dark} strokeWidth={sw} />
          <line x1={x0} y1={y0 + d - 4} x2={x0 + w} y2={y0 + d - 4} stroke={dark} strokeWidth={sw} />
        </g>
      );
    case 'bookshelf': {
      const n = Math.max(2, Math.floor(w / 25));
      return (
        <g>
          <Body r={2} />
          {Array.from({ length: n - 1 }, (_, i) => (
            <line key={i} x1={x0 + ((i + 1) * w) / n} y1={y0} x2={x0 + ((i + 1) * w) / n} y2={y0 + d} stroke={dark} strokeWidth={sw} />
          ))}
        </g>
      );
    }
    case 'tv_stand':
      return (
        <g>
          <Body r={2} />
          <rect x={-w * 0.4} y={y0 + 4} width={w * 0.8} height={5} fill="#111" />
        </g>
      );
    case 'rug':
      return (
        <g opacity={0.75}>
          <Body r={2} />
          <Body fill="none" inset={8} r={2} />
        </g>
      );
    case 'plant': {
      const r = Math.min(w, d) / 2;
      return (
        <g>
          {[0, 72, 144, 216, 288].map((a) => (
            <ellipse key={a} cx={0} cy={-r * 0.45} rx={r * 0.28} ry={r * 0.5} fill={c} stroke={dark} strokeWidth={sw} transform={`rotate(${a})`} />
          ))}
          <circle r={r * 0.25} fill={dark} />
        </g>
      );
    }
    case 'lamp': {
      const r = Math.min(w, d) / 2;
      return (
        <g>
          <circle r={r} fill={light} {...base} />
          <circle r={r * 0.45} fill={c} {...base} />
        </g>
      );
    }
    default:
      return <Body />;
  }
}

/** furniture_options: thumbnails of candidate / catalog furniture */
export function FurnitureIcon({ spec, size = 72 }: { spec: FurnitureSpec; size?: number }) {
  const m = Math.max(spec.width, spec.depth) * 0.12;
  const vb = `${-spec.width / 2 - m} ${-spec.depth / 2 - m} ${spec.width + 2 * m} ${spec.depth + 2 * m}`;
  const scale = Math.max(spec.width, spec.depth) / size;
  return (
    <svg width={size} height={size} viewBox={vb} preserveAspectRatio="xMidYMid meet">
      <FurnitureShape spec={spec} strokeScale={scale} />
    </svg>
  );
}
