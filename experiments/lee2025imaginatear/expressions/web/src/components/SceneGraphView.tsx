// scene_graph (graph medium): node-link view laid out by each node's top-down (x, z) position.
import type { Pose, SceneGraph } from "../../../shared/types";

export function SceneGraphView(props: { graph: SceneGraph; selected?: string | null; highlight?: string[]; userPose?: Pose | null; onSelect?: (id: string) => void }) {
  const { graph } = props;
  const W = 420, H = 340, pad = 30;
  // lay out over the objects (not the raw cloud bounds, which include far background points)
  const xs = graph.nodes.flatMap((n) => [n.min[0], n.max[0]]).concat(props.userPose ? [props.userPose.position[0]] : []);
  const zs = graph.nodes.flatMap((n) => [n.min[2], n.max[2]]).concat(props.userPose ? [props.userPose.position[2]] : []);
  const b = xs.length
    ? { min: [Math.min(...xs) - 1, 0, Math.min(...zs) - 1], max: [Math.max(...xs) + 1, 0, Math.max(...zs) + 1] }
    : graph.bounds;
  const sx = (W - 2 * pad) / Math.max(1, b.max[0] - b.min[0]);
  const sz = (H - 2 * pad) / Math.max(1, b.max[2] - b.min[2]);
  const s = Math.min(sx, sz);
  const X = (x: number) => pad + (x - b.min[0]) * s;
  const Y = (z: number) => pad + (z - b.min[2]) * s;
  const byId = new Map(graph.nodes.map((n) => [n.id, n]));
  return (
    <div className="sg">
      <svg viewBox={`0 0 ${W} ${H}`} className="sg-svg">
        <rect x={0} y={0} width={W} height={H} fill="#121722" rx={8} />
        {graph.edges.map((e, i) => {
          const a = byId.get(e.from), c = byId.get(e.to);
          if (!a || !c) return null;
          const mx = (X(a.centroid[0]) + X(c.centroid[0])) / 2, my = (Y(a.centroid[2]) + Y(c.centroid[2])) / 2;
          return (
            <g key={i}>
              <line x1={X(a.centroid[0])} y1={Y(a.centroid[2])} x2={X(c.centroid[0])} y2={Y(c.centroid[2])} stroke={e.relation === "near" ? "#3a4660" : "#d9a400"} strokeWidth={e.relation === "near" ? 1 : 2} />
              {e.relation !== "near" && <text x={mx} y={my - 3} className="sg-edge">{e.relation}</text>}
            </g>
          );
        })}
        {props.userPose && (
          <g transform={`translate(${X(props.userPose.position[0])},${Y(props.userPose.position[2])}) rotate(${-props.userPose.yawDeg})`}>
            <polygon points="0,-10 6,6 -6,6" fill="#ff3d7f" />
          </g>
        )}
        {graph.nodes.map((n) => {
          const sel = props.selected === n.id;
          const hl = props.highlight?.includes(n.id);
          const fill = n.hidden ? "#555" : n.kind === "virtual" ? "#f08a24" : "#2fa37a";
          return (
            <g key={n.id} transform={`translate(${X(n.centroid[0])},${Y(n.centroid[2])})`} onClick={() => props.onSelect?.(n.id)} style={{ cursor: props.onSelect ? "pointer" : "default" }}>
              <circle r={sel ? 9 : 7} fill={fill} stroke={sel ? "#fff" : hl ? "#ffd400" : "none"} strokeWidth={2} strokeDasharray={n.hidden ? "3 2" : undefined} />
              <text y={-11} className="sg-label">{n.id}</text>
            </g>
          );
        })}
      </svg>
      <div className="muted small">
        v{graph.version} · {graph.nodes.filter((n) => n.kind === "physical").length} physical, {graph.nodes.filter((n) => n.kind === "virtual").length} virtual · {graph.edges.length} relations ·
        <span className="dot" style={{ background: "#2fa37a" }} /> physical <span className="dot" style={{ background: "#f08a24" }} /> virtual <span className="dot" style={{ background: "#ff3d7f" }} /> you
      </div>
    </div>
  );
}
