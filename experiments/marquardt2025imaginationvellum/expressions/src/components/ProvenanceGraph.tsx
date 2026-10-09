// P12 tool translate: provenance_links → provenance_view (node-link diagram, ancestors on top).
import { useMemo } from 'react';
import { extractProvenance } from '../provenance.ts';
import { setState, useStore } from '../store.ts';
import { svgDataUri } from '../svgutil.ts';

const W = 300, ROW = 92, NW = 84, NH = 64;

export function ProvenanceGraph({ focusId }: { focusId: string }) {
  const archive = useStore((s) => s.archive);
  const sketches = useStore((s) => s.board.sketches);
  const svgs = useStore((s) => s.svgs);
  const provenance_links = useMemo(() => extractProvenance(focusId, archive, sketches), [focusId, archive, sketches]);

  const depths = [...new Set(provenance_links.nodes.map((n) => n.depth))].sort((a, b) => b - a);
  const pos = new Map<string, { x: number; y: number; w: number }>();
  depths.forEach((d, row) => {
    const rowNodes = provenance_links.nodes.filter((n) => n.depth === d);
    const gap = W / (rowNodes.length + 1);
    rowNodes.forEach((n, k) => pos.set(n.id, { x: gap * (k + 1), y: row * ROW + NH / 2 + 4, w: Math.min(NW, gap - 6) }));
  });
  const H = depths.length * ROW;

  return (
    <div className="prov" style={{ width: W, height: H }}>
      <svg width={W} height={H} className="prov-links">
        {provenance_links.links.map((l, k) => {
          const a = pos.get(l.from), b = pos.get(l.to);
          if (!a || !b) return null;
          return <path key={k} d={`M${a.x} ${a.y + NH / 2}C${a.x} ${(a.y + b.y) / 2} ${b.x} ${(a.y + b.y) / 2} ${b.x} ${b.y - NH / 2}`}
            fill="none" stroke="#a8a29e" markerEnd="url(#arrow)" />;
        })}
        <defs>
          <marker id="arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
            <path d="M0 0L10 5L0 10z" fill="#a8a29e" />
          </marker>
        </defs>
      </svg>
      {provenance_links.nodes.map((n) => {
        const p = pos.get(n.id)!;
        const style = { left: p.x - p.w / 2, top: p.y - NH / 2, width: p.w, height: NH };
        if (n.kind === 'input') return <div key={n.id} className="prov-input" style={style} title={n.label}>{n.label}</div>;
        const svg = n.svgId ? svgs[n.svgId] : undefined;
        return (
          <button key={n.id} className={`prov-sketch${n.focus ? ' focus' : ''}${n.onBoard ? '' : ' gone'}`} style={style}
            title={`${n.label}${n.onBoard ? '' : ' (removed from canvas)'}`}
            onClick={() => n.onBoard && setState({ selection: [n.id] })}>
            {svg && <img src={svgDataUri(svg)} alt="" />}
            <span>{n.label.replace(/^P\d+ /, '')}</span>
          </button>
        );
      })}
    </div>
  );
}
