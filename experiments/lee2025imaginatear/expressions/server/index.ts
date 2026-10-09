// HTTP API: one endpoint per transformation, so the client can show every intermediate
// representation and insert the human steps between them.
import express, { type Request, type Response } from "express";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import type { ActionPlan, CaptureFrame, Mesh, Placement, Pose, RemoveInstruction, Vec3 } from "../shared/types.ts";
import { ActionPlanSchema } from "../shared/types.ts";
import { store } from "./state.ts";
import { runProcess1 } from "./pipeline/process1.ts";
import { tool8Execute, tool8Match, PRESETS } from "./assets/tool8_library.ts";
import { tool9Execute, tool9Extract, type ExecuteOp } from "./scene/tool9.ts";
import {
  model6Generate, model7Assign, model8Expand, model9Generate, model10Extract, model11Translate,
  model12Place, model12PoseUpdate, model12Select,
} from "./model/authoring.ts";

const app = express();
app.use(express.json({ limit: "200mb" }));

const allMeshes = () => new Map<string, Mesh>([...PRESETS, ...store.session.generatedMeshes].map((m) => [m.id, m]));
function graphOr404(res: Response) {
  const g = store.currentGraph();
  if (!g) res.status(409).json({ error: "No scene graph yet — run the scan (process 1) first." });
  return g;
}
const h = (fn: (req: Request, res: Response) => Promise<unknown> | unknown) => async (req: Request, res: Response) => {
  try {
    const out = await fn(req, res);
    if (!res.headersSent) res.json(out);
  } catch (e) {
    console.error(e);
    if (!res.headersSent) res.status(500).json({ error: e instanceof Error ? e.message : String(e) });
  }
};
const plan = (req: Request): ActionPlan => ActionPlanSchema.parse(req.body.plan);

// ---------- state ----------
app.get("/api/state", h(() => ({
  sceneGraph: store.currentGraph(),
  versions: store.session.sceneGraphs.length,
  generatedMeshes: store.session.generatedMeshes,
  manualIdeas: store.session.manualIdeas,
  brainstorm: store.session.brainstorm,
  selectedIdea: store.session.selectedIdea,
  hasScan: !!store.scan,
})));
app.get("/api/scan", h(() => store.scan));
app.post("/api/reset", h(() => { store.reset(); return { ok: true }; }));

// ---------- process 1 (streams NDJSON progress) ----------
app.post("/api/process1", async (req, res) => {
  res.setHeader("Content-Type", "application/x-ndjson");
  res.setHeader("Cache-Control", "no-cache");
  const send = (o: unknown) => res.write(JSON.stringify(o) + "\n");
  try {
    const frames = req.body.frames as CaptureFrame[];
    const { scan, sceneGraph } = await runProcess1(frames, (e) => send(e));
    store.scan = scan;
    store.session.sceneGraphs = [sceneGraph];
    store.saveScan();
    store.saveSession();
    send({ step: "process 1", status: "done", data: { sceneGraph } });
  } catch (e) {
    send({ step: "process 1", status: "error", detail: e instanceof Error ? e.message : String(e) });
  }
  res.end();
});

// ---------- process 3 / 6: ideas ----------
app.post("/api/ideas/manual", h((req) => {
  const ideas = req.body.ideas;
  if (!Array.isArray(ideas)) throw new Error("ideas must be a list");
  store.session.manualIdeas = ideas.map(String).filter((s) => s.trim()).slice(0, 200);
  store.saveSession();
  return { manualIdeas: store.session.manualIdeas };
}));
app.post("/api/ideas/select", h((req) => {
  store.session.selectedIdea = req.body.idea ? String(req.body.idea) : null;
  store.saveSession();
  return { selectedIdea: store.session.selectedIdea };
}));

// ---------- processes 4 & 5: model_6 generate ----------
app.post("/api/model6/generate", h(async (req, res) => {
  const g = graphOr404(res); if (!g) return;
  const mode = req.body.mode === "suggestions" ? "suggestions" : "idea";
  const request = String(req.body.request ?? "").trim();
  if (!request) throw new Error("empty brainstorm request");
  const out = await model6Generate(g, request, mode);
  const entry = { request, mode, at: new Date().toISOString(), ...(Array.isArray(out) ? { suggestions: out } : { idea: out }) } as const;
  store.session.brainstorm.push(entry);
  store.saveSession();
  return entry;
}));

// ---------- model_7 assign ----------
app.post("/api/model7/assign", h(async (req, res) => {
  const g = graphOr404(res); if (!g) return;
  const request = String(req.body.request ?? "").trim();
  if (!request) throw new Error("empty request");
  return model7Assign(g, request, (req.body.userPose as Pose | undefined) ?? null);
}));

// ---------- tool_8 ----------
app.get("/api/tool8/execute", h(() => tool8Execute()));
app.post("/api/tool8/match", h((req) => {
  const m = tool8Match(plan(req), [...PRESETS, ...store.session.generatedMeshes]);
  if (!m) throw new Error("No existing asset matches that request. Try asking to create a new one.");
  return m;
}));

// ---------- creation chain ----------
app.post("/api/tool9/extract", h((req) => ({ assetPrompt: tool9Extract(plan(req)) })));
app.post("/api/model8/expand", h(async (req) => ({ boostedPrompt: await model8Expand(String(req.body.assetPrompt)) })));
app.post("/api/model9/generate", h(async (req) => ({ svg: await model9Generate(String(req.body.boostedPrompt), req.body.variant) })));
app.post("/api/model10/extract", h(async (req) => ({ svg: await model10Extract(String(req.body.svg)) })));
app.post("/api/model11/translate", h(async (req) => {
  const mesh = await model11Translate(String(req.body.svg), plan(req), `gen_${randomUUID().slice(0, 8)}`);
  store.session.generatedMeshes.push(mesh);
  store.saveSession();
  return mesh;
}));

// ---------- model_12 ----------
app.post("/api/model12/place", h(async (req, res) => {
  const g = graphOr404(res); if (!g) return;
  const mesh = allMeshes().get(String(req.body.meshId));
  if (!mesh) throw new Error("unknown mesh");
  return model12Place(g, mesh, plan(req), Math.max(1, Math.min(4, Number(req.body.count) || 1)));
}));
app.post("/api/model12/pose-update", h(async (req, res) => {
  const g = graphOr404(res); if (!g) return;
  return model12PoseUpdate(g, plan(req), Math.max(1, Math.min(4, Number(req.body.count) || 1)));
}));
app.post("/api/model12/select-removal", h(async (req, res) => {
  const g = graphOr404(res); if (!g) return;
  return model12Select(g, plan(req), req.body.mode === "options" ? "options" : "targets");
}));

// ---------- tool_9 execute ----------
app.post("/api/tool9/execute", h((req, res) => {
  const g = graphOr404(res); if (!g) return;
  const b = req.body as
    | { type: "add"; meshId: string; placement: Pick<Placement, "position" | "yawDeg" | "scale"> }
    | { type: "pose"; objectId: string; position: Vec3; yawDeg: number; scale: number; hidden?: boolean }
    | { type: "remove"; nodeIds: string[]; instruction: RemoveInstruction };
  const meshes = allMeshes();
  let op: ExecuteOp;
  if (b.type === "add") {
    const mesh = meshes.get(b.meshId);
    if (!mesh) throw new Error("unknown mesh");
    op = { type: "add", mesh, placement: b.placement };
  } else if (b.type === "pose") op = b;
  else if (b.type === "remove") {
    if (b.instruction !== "delete" && b.instruction !== "hide") throw new Error("instruction must be delete or hide");
    if (!b.nodeIds?.length) throw new Error("nothing selected to remove");
    op = b;
  } else throw new Error("unknown op");
  const next = tool9Execute(g, op, meshes);
  store.session.sceneGraphs.push(next);
  store.saveSession();
  return { sceneGraph: next };
}));

// ---------- static (production) ----------
const dist = join(process.cwd(), "dist");
if (existsSync(dist)) {
  app.use(express.static(dist));
  app.get(/^\/(?!api).*/, (_req, res) => res.sendFile(join(dist, "index.html")));
}

const port = Number(process.env.PORT || 8787);
const server = app.listen(port, () => console.log(`System X server on http://localhost:${port}`));
server.requestTimeout = 0;
server.headersTimeout = 0;
