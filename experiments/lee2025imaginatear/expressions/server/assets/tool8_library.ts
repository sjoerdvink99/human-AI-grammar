// tool_8: asset library. execute → preset_models_1; match → retrieved_mesh_1.
import type { ActionPlan, Mesh, Part } from "../../shared/types.ts";
import { normaliseMesh } from "./meshUtil.ts";

const P = (shape: Part["shape"], size: number[], position: [number, number, number], color: string, rotation: [number, number, number] = [0, 0, 0]): Part => ({ shape, size, position, rotation, color });

const RAW: { id: string; name: string; description: string; parts: Part[] }[] = [
  { id: "preset_bench", name: "Wooden bench", description: "park bench seat wooden", parts: [
    P("box", [1.6, 0.06, 0.45], [0, 0.45, 0], "#8b5a2b"), P("box", [1.6, 0.4, 0.05], [0, 0.7, -0.2], "#8b5a2b"),
    P("box", [0.06, 0.45, 0.4], [-0.7, 0.225, 0], "#333333"), P("box", [0.06, 0.45, 0.4], [0.7, 0.225, 0], "#333333")] },
  { id: "preset_tree", name: "Small tree", description: "tree plant green foliage", parts: [
    P("cylinder", [0.1, 0.14, 1.4], [0, 0.7, 0], "#6b4423"), P("sphere", [0.7], [0, 1.9, 0], "#2e8b3a"), P("sphere", [0.5], [0.35, 1.6, 0.2], "#38a048")] },
  { id: "preset_lamp", name: "Street lamp", description: "lamp light post lantern", parts: [
    P("cylinder", [0.05, 0.07, 3], [0, 1.5, 0], "#2b2b2b"), P("sphere", [0.18], [0, 3.1, 0], "#fff3b0"), P("cone", [0.25, 0.2], [0, 3.3, 0], "#2b2b2b")] },
  { id: "preset_table", name: "Round table", description: "table cafe picnic", parts: [
    P("cylinder", [0.5, 0.5, 0.05], [0, 0.75, 0], "#d9d9d9"), P("cylinder", [0.04, 0.04, 0.72], [0, 0.36, 0], "#555555"), P("cylinder", [0.25, 0.25, 0.03], [0, 0.015, 0], "#555555")] },
  { id: "preset_umbrella", name: "Parasol", description: "umbrella parasol shade sun", parts: [
    P("cylinder", [0.03, 0.03, 2.3], [0, 1.15, 0], "#eeeeee"), P("cone", [1.2, 0.5], [0, 2.3, 0], "#e0453a")] },
  { id: "preset_planter", name: "Flower planter", description: "flowers pot planter plant garden", parts: [
    P("cylinder", [0.35, 0.28, 0.5], [0, 0.25, 0], "#b5651d"), P("sphere", [0.12], [0, 0.6, 0], "#e84a8a"), P("sphere", [0.1], [0.15, 0.58, 0.05], "#f5d33b"), P("sphere", [0.1], [-0.14, 0.57, -0.06], "#9b59d0")] },
  { id: "preset_sign", name: "Signpost", description: "sign post board notice information", parts: [
    P("cylinder", [0.04, 0.04, 1.6], [0, 0.8, 0], "#6b4423"), P("box", [0.9, 0.5, 0.04], [0, 1.45, 0.05], "#f2e6c9")] },
  { id: "preset_chair", name: "Chair", description: "chair seat", parts: [
    P("box", [0.45, 0.05, 0.45], [0, 0.45, 0], "#4a7ab0"), P("box", [0.45, 0.45, 0.05], [0, 0.7, -0.2], "#4a7ab0"),
    P("cylinder", [0.02, 0.02, 0.45], [-0.2, 0.225, -0.2], "#333333"), P("cylinder", [0.02, 0.02, 0.45], [0.2, 0.225, -0.2], "#333333"),
    P("cylinder", [0.02, 0.02, 0.45], [-0.2, 0.225, 0.2], "#333333"), P("cylinder", [0.02, 0.02, 0.45], [0.2, 0.225, 0.2], "#333333")] },
  { id: "preset_balloons", name: "Balloon bunch", description: "balloons party celebration", parts: [
    P("sphere", [0.22], [0, 1.9, 0], "#e63946"), P("sphere", [0.2], [0.3, 1.75, 0.1], "#457b9d"), P("sphere", [0.2], [-0.25, 1.8, -0.1], "#f4a261"),
    P("cylinder", [0.005, 0.005, 1.7], [0, 0.85, 0], "#dddddd"), P("box", [0.2, 0.1, 0.2], [0, 0.05, 0], "#555555")] },
  { id: "preset_snowman", name: "Snowman", description: "snowman winter snow figure", parts: [
    P("sphere", [0.4], [0, 0.4, 0], "#fafafa"), P("sphere", [0.3], [0, 1.0, 0], "#fafafa"), P("sphere", [0.2], [0, 1.45, 0], "#fafafa"),
    P("cone", [0.04, 0.2], [0, 1.45, 0.25], "#ff8c1a", [90, 0, 0]), P("cylinder", [0.15, 0.15, 0.25], [0, 1.75, 0], "#222222")] },
  { id: "preset_box", name: "Gift box", description: "box present gift crate package", parts: [
    P("box", [0.5, 0.4, 0.5], [0, 0.2, 0], "#c0392b"), P("box", [0.52, 0.42, 0.08], [0, 0.2, 0], "#f1c40f"), P("box", [0.08, 0.42, 0.52], [0, 0.2, 0], "#f1c40f")] },
];

export const PRESETS: Mesh[] = RAW.map((r) => normaliseMesh({ name: r.name, parts: r.parts }, { id: r.id, source: "preset", description: r.description }));

/** tool_8 execute: load the preset model library → preset_models_1 */
export function tool8Execute(): Mesh[] {
  return PRESETS;
}

const STOP = new Set(["a", "an", "the", "of", "with", "and", "some", "one", "my", "that", "this", "to", "in", "on", "near", "put", "place", "add"]);
const tokens = (s: string) => s.toLowerCase().replace(/[^a-z0-9 ]/g, " ").split(/\s+/).filter((t) => t && !STOP.has(t)).map((t) => t.replace(/(es|s)$/, ""));

/** tool_8 match: existing_asset_plan_1 → retrieved_mesh_1 (token-overlap retrieval over presets + generated assets) */
export function tool8Match(plan: ActionPlan, library: Mesh[]): { mesh: Mesh; score: number } | null {
  const q = new Set(tokens(`${plan.assetDescription} ${plan.targetDescription}`));
  if (!q.size) return null;
  let best: { mesh: Mesh; score: number } | null = null;
  for (const m of library) {
    const t = new Set(tokens(`${m.name} ${m.description ?? ""}`));
    let hit = 0;
    for (const w of q) if (t.has(w)) hit++;
    const score = hit / q.size;
    if (score > 0 && (!best || score > best.score || (score === best.score && m.source === "generated"))) best = { mesh: m, score };
  }
  return best;
}
