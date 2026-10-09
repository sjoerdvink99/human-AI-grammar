// r6: artifact visual — composed from r3*, r4*, r5 by composeConceptMap (tool compose).
import type { AttributeLabel, Concept, TopicLabel } from "../../shared/types.ts";
import { composeConceptMap } from "../lib/tools.ts";

export function ConceptMap({ concepts, attributes, topic }: { concepts: Concept[]; attributes: AttributeLabel[]; topic: TopicLabel }) {
  const model = composeConceptMap(concepts, attributes, topic);
  const byId = new Map(model.nodes.map((n) => [n.id, n]));
  return (
    <svg viewBox={`0 0 ${model.width} ${model.height}`} width="100%" className="concept-map">
      {model.links.map((l, i) => {
        const a = byId.get(l.source)!;
        const b = byId.get(l.target)!;
        const mx = (a.x + b.x) / 2;
        return <path key={i} d={`M${a.x},${a.y} C${mx},${a.y} ${mx},${b.y} ${b.x},${b.y}`} className="cm-link" />;
      })}
      {model.nodes.map((n) => (
        <g key={n.id} transform={`translate(${n.x},${n.y})`} className={`cm-node cm-${n.kind} ${n.label === "none" ? "cm-none" : ""}`}>
          <rect x={n.kind === "topic" ? -80 : -100} y={-15} width={n.kind === "topic" ? 160 : 200} height={30} rx={n.kind === "concept" ? 15 : 4} />
          <text textAnchor="middle" dominantBaseline="middle" y={n.sub && n.kind !== "topic" ? -4 : 0}>
            {n.label.length > 28 ? n.label.slice(0, 27) + "…" : n.label}
          </text>
          {n.sub && n.kind === "concept" && (
            <text textAnchor="middle" y={9} className="cm-sub">
              {n.sub}
            </text>
          )}
          {n.kind === "topic" && (
            <text textAnchor="middle" y={-22} className="cm-sub">
              topic · {n.sub}
            </text>
          )}
        </g>
      ))}
    </svg>
  );
}
