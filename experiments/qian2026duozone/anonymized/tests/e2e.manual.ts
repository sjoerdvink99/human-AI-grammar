// Manual end-to-end check of process 2 against the running API (PORT env, default 8787).
import { footprintById, recordById } from "../shared/catalog";
import { buildCandidates, composeLayoutPrompt, evaluateFeasibility, executeLayoutPlan } from "../shared/tools";
import { DEFAULT_ROOM } from "../src/components/AiMode";
import { translateToScene } from "../src/engine/scene";
import { detectConflicts } from "../src/engine/conflicts";

const base = `http://localhost:${process.env.PORT ?? 8787}`;
const post = async (u: string, b: unknown) => {
  const r = await fetch(base + u, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(b) });
  const j = await r.json();
  if (!r.ok) throw new Error(j.error);
  return j;
};
const room = DEFAULT_ROOM;
const request = "A cozy reading room for two with a sofa for guests, facing the window";
const candidates = buildCandidates({ "sofa-3": 1, "sofa-l": 1, "chair-arm": 2, "table-coffee": 1, "lamp-floor": 1, "rug-large": 1, "bookcase": 1, "tv-wall": 1 }, footprintById, recordById);
const { choices } = await post("/api/select", { request, room, candidates });
console.log("r8+r9", choices);
const table = evaluateFeasibility(room, candidates, choices, new Map([...recordById.values()].map((r) => [r.assetId, r.price])));
console.log("r10", table.verdict, table.issues);
const prompt = composeLayoutPrompt(request, room, candidates, choices, table);
const { plan } = await post("/api/assign", { prompt, candidateIds: choices.filter((c: any) => c.include).map((c: any) => c.candidateId) });
console.log("r12", plan);
const { items, warnings } = executeLayoutPlan(room, candidates, plan);
const scene = translateToScene(room, items);
console.log("r14 items", scene.items.length, "warnings", warnings);
console.log("conflicts in generated layout:", detectConflicts(room, scene.items, scene.openings, []).map((c) => c.message));
