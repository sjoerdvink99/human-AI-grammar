// preference_projections_1* — three linked PCA views. [human select] by lasso → player_group_1;
// clicking a point inside the group toggles it as a representative → representatives_1.
import * as d3 from "d3";
import { useRef, useState } from "react";
import type { Projection } from "../../shared/types.ts";

interface Props {
  projections: Projection[];
  group: string[];
  representatives: string[];
  focus?: string;
  uncertain: string[];
  hover?: string;
  onHover: (id?: string) => void;
  onLasso: (ids: string[], additive: boolean) => void;
  onToggleRep: (id: string) => void;
}

const W = 250;
const H = 210;
const M = 12;

function View({ proj, ...p }: Props & { proj: Projection }) {
  const [path, setPath] = useState<[number, number][] | null>(null);
  const drawing = useRef(false);
  const additive = useRef(false);
  const x = d3.scaleLinear().domain(d3.extent(proj.points, (d) => d.x) as [number, number]).nice().range([M, W - M]);
  const y = d3.scaleLinear().domain(d3.extent(proj.points, (d) => d.y) as [number, number]).nice().range([H - M, M]);
  const group = new Set(p.group);
  const reps = new Set(p.representatives);
  const unc = new Set(p.uncertain);

  const local = (e: React.PointerEvent<SVGSVGElement>): [number, number] => {
    const r = e.currentTarget.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top];
  };

  return (
    <div className="proj">
      <div className="projtitle">{proj.name}</div>
      <svg
        width={W}
        height={H}
        onPointerDown={(e) => {
          if ((e.target as Element).tagName === "circle") return;
          drawing.current = true;
          additive.current = e.shiftKey;
          (e.currentTarget as Element).setPointerCapture(e.pointerId);
          setPath([local(e)]);
        }}
        onPointerMove={(e) => {
          if (!drawing.current) return;
          const pt = local(e);
          setPath((ps) => (ps ? [...ps, pt] : ps));
        }}
        onPointerUp={() => {
          drawing.current = false;
          if (path && path.length > 3) {
            const ids = proj.points.filter((d) => d3.polygonContains(path, [x(d.x), y(d.y)])).map((d) => d.player_id);
            p.onLasso(ids, additive.current);
          }
          setPath(null);
        }}
      >
        <rect width={W} height={H} fill="#fff" stroke="#e3e3e3" />
        {proj.points.map((d) => {
          const inG = group.has(d.player_id);
          const isRep = reps.has(d.player_id);
          return (
            <circle
              key={d.player_id}
              cx={x(d.x)}
              cy={y(d.y)}
              r={isRep ? 6 : p.hover === d.player_id ? 6 : 4}
              fill={unc.has(d.player_id) ? "#d62728" : isRep ? "#ff9f1c" : inG ? "#3a7bd5" : "#c4c4c4"}
              stroke={p.focus === d.player_id ? "#111" : isRep ? "#a35f00" : "none"}
              strokeWidth={2}
              opacity={group.size && !inG ? 0.55 : 1}
              style={{ cursor: inG ? "pointer" : "default" }}
              onPointerEnter={() => p.onHover(d.player_id)}
              onPointerLeave={() => p.onHover(undefined)}
              onClick={() => inG && p.onToggleRep(d.player_id)}
            >
              <title>{d.player_id}{inG ? " — click to toggle representative" : ""}</title>
            </circle>
          );
        })}
        {path && <path d={`M${path.map((q) => q.join(",")).join("L")}Z`} fill="rgba(58,123,213,0.1)" stroke="#3a7bd5" strokeDasharray="4 3" />}
      </svg>
    </div>
  );
}

export default function Projections(props: Props) {
  return (
    <div>
      <div className="hint">Drag a lasso in any view to select the player group (shift-drag adds). Click a group member to mark it as a representative.</div>
      <div className="projgrid">
        {props.projections.map((proj) => (
          <View key={proj.name} proj={proj} {...props} />
        ))}
      </div>
      <div className="legend">
        <span><i style={{ background: "#c4c4c4" }} /> other</span>
        <span><i style={{ background: "#3a7bd5" }} /> group</span>
        <span><i style={{ background: "#ff9f1c" }} /> representative</span>
        <span><i style={{ background: "#d62728" }} /> uncertain</span>
      </div>
    </div>
  );
}
