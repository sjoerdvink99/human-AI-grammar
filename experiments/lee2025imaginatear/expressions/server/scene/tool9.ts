// tool_9: scene runtime. extract → asset_prompt; execute → scene_graph_{n+1} (+ ar_scene re-render on the client).
import type { ActionPlan, Mesh, Placement, RemoveInstruction, SceneGraph, SceneNode, Vec3 } from "../../shared/types.ts";
import { computeEdges, round3 } from "../pipeline/tools.ts";

/** tool_9 extract: action_plan → asset_prompt */
export function tool9Extract(plan: ActionPlan): string {
  return (plan.assetDescription || plan.summary).trim();
}

export type ExecuteOp =
  | { type: "add"; mesh: Mesh; placement: Pick<Placement, "position" | "yawDeg" | "scale"> }
  | { type: "pose"; objectId: string; position: Vec3; yawDeg: number; scale: number; hidden?: boolean }
  | { type: "remove"; nodeIds: string[]; instruction: RemoveInstruction };

function virtualBounds(mesh: Mesh, position: Vec3, yawDeg: number, scale: number) {
  const yaw = (yawDeg * Math.PI) / 180;
  const c = Math.abs(Math.cos(yaw)), s = Math.abs(Math.sin(yaw));
  const hx = ((mesh.max[0] - mesh.min[0]) / 2) * scale, hz = ((mesh.max[2] - mesh.min[2]) / 2) * scale;
  const ex = c * hx + s * hz, ez = s * hx + c * hz;
  const h = (mesh.max[1] - mesh.min[1]) * scale;
  return { min: round3([position[0] - ex, position[1], position[2] - ez]), max: round3([position[0] + ex, position[1] + h, position[2] + ez]), centroid: round3([position[0], position[1] + h / 2, position[2]]) };
}

/** Clamp a placement into the reconstructed site so validated outputs stay in-scene. */
export function clampPosition(g: SceneGraph, p: Vec3): Vec3 {
  const m = 1.5;
  return [
    Math.min(g.bounds.max[0] + m, Math.max(g.bounds.min[0] - m, p[0])),
    Math.min(g.bounds.max[1], Math.max(g.groundY, p[1])),
    Math.min(g.bounds.max[2] + m, Math.max(g.bounds.min[2] - m, p[2])),
  ];
}

/** tool_9 execute: apply an operation and return the next scene-graph version. */
export function tool9Execute(g: SceneGraph, op: ExecuteOp, meshes: Map<string, Mesh>): SceneGraph {
  let nodes = g.nodes.map((n) => ({ ...n }));
  if (op.type === "add") {
    const position = clampPosition(g, op.placement.position);
    const n = nodes.filter((x) => x.meshId === op.mesh.id).length + 1;
    const slug = op.mesh.name.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "");
    let id = `virtual_${slug}_${n}`;
    while (nodes.some((x) => x.id === id)) id += "x";
    nodes.push({
      id, kind: "virtual", label: op.mesh.name.toLowerCase(), meshId: op.mesh.id,
      position, yawDeg: op.placement.yawDeg, scale: op.placement.scale,
      ...virtualBounds(op.mesh, position, op.placement.yawDeg, op.placement.scale),
    });
  } else if (op.type === "pose") {
    const node = nodes.find((x) => x.id === op.objectId);
    if (!node || node.kind !== "virtual") throw new Error(`unknown virtual object ${op.objectId}`);
    const mesh = meshes.get(node.meshId!);
    if (!mesh) throw new Error(`mesh ${node.meshId} missing`);
    const position = clampPosition(g, op.position);
    Object.assign(node, { position, yawDeg: op.yawDeg, scale: op.scale }, virtualBounds(mesh, position, op.yawDeg, op.scale));
    if (op.hidden !== undefined) node.hidden = op.hidden;
  } else {
    for (const id of op.nodeIds) {
      const node = nodes.find((x) => x.id === id);
      if (!node || node.kind !== "virtual") throw new Error(`can only remove placed virtual objects (${id})`);
    }
    nodes = op.instruction === "delete" ? nodes.filter((x) => !op.nodeIds.includes(x.id)) : nodes.map((x) => (op.nodeIds.includes(x.id) ? { ...x, hidden: true } : x));
  }
  return { ...g, version: g.version + 1, nodes, edges: computeEdges(nodes as SceneNode[]) };
}
