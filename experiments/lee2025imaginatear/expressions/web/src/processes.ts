// Client orchestration of the voice-command processes 8–14. Each function walks the design's
// transformations in order, publishing every intermediate representation to the run card and
// pausing at [human select] steps until the person chooses.
import type { ActionPlan, Mesh, Placement, Pose, PoseUpdate, RemovalTarget, SceneGraph } from "../../shared/types";
import { api } from "./api";

export type StepView =
  | { kind: "text"; text: string }
  | { kind: "plan"; plan: ActionPlan }
  | { kind: "svgs"; svgs: string[] }
  | { kind: "meshes"; meshes: Mesh[] };

export interface RunStep { name: string; label: string; status: "running" | "done" | "error"; view?: StepView }

export interface ChoiceOption {
  key: string;
  label: string;
  detail?: string;
  mesh?: Mesh;
  placement?: Placement; // ghost preview for placement / pose options
  objectId?: string; // removal / pose options
}
export interface Choice {
  step: string; // design step, e.g. "human select"
  prompt: string;
  kind: "mesh" | "placement" | "pose" | "removal";
  previewMesh?: Mesh; // mesh used to preview placement options
  options: ChoiceOption[];
  resolve: (index: number) => void;
  cancel: () => void;
}

export interface Run {
  id: string;
  request: string;
  process: number | null;
  title: string;
  steps: RunStep[];
  choice?: Choice;
  error?: string;
  done?: boolean;
}

export interface RunCtx {
  run: Run;
  update: () => void;
  graph: () => SceneGraph;
  setGraph: (g: SceneGraph) => void;
  meshById: (id: string) => Mesh | undefined;
  addGeneratedMesh: (m: Mesh) => void;
}

class Cancelled extends Error {}

async function step<T>(ctx: RunCtx, name: string, label: string, fn: () => Promise<T>, view?: (r: T) => StepView): Promise<T> {
  const s: RunStep = { name, label, status: "running" };
  ctx.run.steps.push(s);
  ctx.update();
  try {
    const r = await fn();
    s.status = "done";
    if (view) s.view = view(r);
    ctx.update();
    return r;
  } catch (e) {
    s.status = "error";
    ctx.update();
    throw e;
  }
}

function choose(ctx: RunCtx, c: Omit<Choice, "resolve" | "cancel">): Promise<number> {
  return new Promise((resolve, reject) => {
    ctx.run.choice = {
      ...c,
      resolve: (i) => { ctx.run.choice = undefined; ctx.run.steps.push({ name: c.step, label: `chose: ${c.options[i].label}`, status: "done" }); ctx.update(); resolve(i); },
      cancel: () => { ctx.run.choice = undefined; ctx.update(); reject(new Cancelled("cancelled")); },
    };
    ctx.update();
  });
}

async function execute(ctx: RunCtx, op: Parameters<typeof api.tool9Execute>[0]) {
  const { sceneGraph } = await step(ctx, "tool_9 execute", "Update scene graph and AR scene", () => api.tool9Execute(op), (r) => ({ kind: "text", text: `scene_graph_${r.sceneGraph.version}` }));
  ctx.setGraph(sceneGraph);
}

/** Entry point: transcript (from model_5) → model_7 assign → route to process 8/9/10/11/12/13/14. */
export async function runCommand(ctx: RunCtx, request: string, spoken: boolean, letMeChoose: boolean, userPose: Pose | null) {
  const { run } = ctx;
  try {
    run.steps.push({ name: spoken ? "model_5 translate" : "typed request", label: `“${request}”`, status: "done" });
    // Process 8 is the only branch whose model_7 sees user_pose; with "let me choose" the
    // branches (9, 12, 14) do not carry it.
    const plan = await step(ctx, "model_7 assign", "Interpret the command", () => api.model7(request, letMeChoose ? null : userPose), (p) => ({ kind: "plan", plan: p }));
    switch (plan.intent) {
      case "create_new": return letMeChoose ? await process9(ctx, plan) : await process8(ctx, plan);
      case "use_existing": return await process10(ctx, plan);
      case "edit": return letMeChoose ? await process12(ctx, plan) : await process11(ctx, plan);
      case "remove": return letMeChoose ? await process14(ctx, plan) : await process13(ctx, plan);
      default:
        throw new Error("I could not tell whether to create, reuse, edit or remove something. Try rephrasing.");
    }
  } catch (e) {
    if (!(e instanceof Cancelled)) run.error = e instanceof Error ? e.message : String(e);
    else run.error = "Cancelled.";
  } finally {
    run.done = true;
    ctx.update();
  }
}

const setProc = (ctx: RunCtx, n: number, title: string) => { ctx.run.process = n; ctx.run.title = title; ctx.update(); };

async function process8(ctx: RunCtx, plan: ActionPlan) {
  setProc(ctx, 8, "Create a new asset (auto)");
  const { assetPrompt } = await step(ctx, "tool_9 extract", "Extract asset prompt", () => api.tool9Extract(plan), (r) => ({ kind: "text", text: r.assetPrompt }));
  const { boostedPrompt } = await step(ctx, "model_8 expand", "Boost the prompt", () => api.model8(assetPrompt), (r) => ({ kind: "text", text: r.boostedPrompt }));
  const ref = await step(ctx, "model_9 generate", "Generate reference image", () => api.model9(boostedPrompt), (r) => ({ kind: "svgs", svgs: [r.svg] }));
  const fg = await step(ctx, "model_10 extract", "Remove background", () => api.model10(ref.svg), (r) => ({ kind: "svgs", svgs: [r.svg] }));
  const mesh = await step(ctx, "model_11 translate", "Lift image to 3D", () => api.model11(fg.svg, plan), (m) => ({ kind: "meshes", meshes: [m] }));
  ctx.addGeneratedMesh(mesh);
  const [placement] = await step(ctx, "model_12 generate", "Plan placement", () => api.model12Place(mesh.id, plan, 1), (p) => ({ kind: "text", text: p[0].rationale }));
  await execute(ctx, { type: "add", meshId: mesh.id, placement });
}

async function process9(ctx: RunCtx, plan: ActionPlan) {
  setProc(ctx, 9, "Create a new asset (with choices)");
  const N = 3;
  const { assetPrompt } = await step(ctx, "tool_9 extract", "Extract asset prompt", () => api.tool9Extract(plan), (r) => ({ kind: "text", text: r.assetPrompt }));
  const { boostedPrompt } = await step(ctx, "model_8 expand", "Boost the prompt", () => api.model8(assetPrompt), (r) => ({ kind: "text", text: r.boostedPrompt }));
  const refs = await step(ctx, "model_9 generate", `Generate ${N} reference images`, () => Promise.all(Array.from({ length: N }, (_, i) => api.model9(boostedPrompt, { index: i, of: N }).then((r) => r.svg))), (s) => ({ kind: "svgs", svgs: s }));
  const fgs = await step(ctx, "model_10 extract", "Remove backgrounds", () => Promise.all(refs.map((s) => api.model10(s).then((r) => r.svg))), (s) => ({ kind: "svgs", svgs: s }));
  const settled = await step(ctx, "model_11 translate", "Lift images to 3D", () => Promise.allSettled(fgs.map((s) => api.model11(s, plan))), (r) => ({ kind: "meshes", meshes: r.flatMap((x) => (x.status === "fulfilled" ? [x.value] : [])) }));
  const meshes = settled.flatMap((x) => (x.status === "fulfilled" ? [x.value] : []));
  if (!meshes.length) throw new Error("No 3D model could be generated.");
  meshes.forEach(ctx.addGeneratedMesh);
  const mi = await choose(ctx, { step: "human select", prompt: "Pick the 3D model to use", kind: "mesh", options: meshes.map((m, i) => ({ key: m.id, label: `${i + 1}. ${m.name}`, mesh: m })) });
  const chosen = meshes[mi];
  const options = await step(ctx, "model_12 generate", "Propose placement options", () => api.model12Place(chosen.id, plan, 3), (p) => ({ kind: "text", text: `${p.length} options` }));
  const pi = await choose(ctx, { step: "human select", prompt: "Pick a placement (previewed in the view)", kind: "placement", previewMesh: chosen, options: options.map((p, i) => ({ key: String(i), label: `Option ${i + 1}`, detail: p.rationale, placement: p })) });
  await execute(ctx, { type: "add", meshId: chosen.id, placement: options[pi] });
}

async function process10(ctx: RunCtx, plan: ActionPlan) {
  setProc(ctx, 10, "Reuse an existing asset");
  const match = await step(ctx, "tool_8 match", "Retrieve from the asset library", () => api.tool8Match(plan), (r) => ({ kind: "meshes", meshes: [r.mesh] }));
  const mesh = match.mesh;
  const options = await step(ctx, "model_12 generate", "Propose placement options", () => api.model12Place(mesh.id, plan, 3), (p) => ({ kind: "text", text: `${p.length} options` }));
  const pi = await choose(ctx, { step: "human select", prompt: "Pick a placement (previewed in the view)", kind: "placement", previewMesh: mesh, options: options.map((p, i) => ({ key: String(i), label: `Option ${i + 1}`, detail: p.rationale, placement: p })) });
  await execute(ctx, { type: "add", meshId: mesh.id, placement: options[pi] });
}

function poseOption(u: PoseUpdate, i: number): ChoiceOption {
  return { key: String(i), label: `Option ${i + 1}: ${u.objectId}`, detail: `${u.rationale} → pos (${u.position.map((v) => v.toFixed(1)).join(", ")}), yaw ${u.yawDeg.toFixed(0)}°, ×${u.scale.toFixed(2)}`, placement: u, objectId: u.objectId };
}

async function process11(ctx: RunCtx, plan: ActionPlan) {
  setProc(ctx, 11, "Edit an object (auto)");
  const [u] = await step(ctx, "model_12 generate", "Compute pose update", () => api.model12PoseUpdate(plan, 1), (r) => ({ kind: "text", text: poseOption(r[0], 0).detail! }));
  await execute(ctx, { type: "pose", objectId: u.objectId, position: u.position, yawDeg: u.yawDeg, scale: u.scale });
}

async function process12(ctx: RunCtx, plan: ActionPlan) {
  setProc(ctx, 12, "Edit an object (with choices)");
  const opts = await step(ctx, "model_12 generate", "Propose pose updates", () => api.model12PoseUpdate(plan, 3), (r) => ({ kind: "text", text: `${r.length} options` }));
  const i = await choose(ctx, { step: "human select", prompt: "Pick a pose update (previewed in the view)", kind: "pose", options: opts.map(poseOption) });
  const u = opts[i];
  await execute(ctx, { type: "pose", objectId: u.objectId, position: u.position, yawDeg: u.yawDeg, scale: u.scale });
}

const removalText = (t: RemovalTarget[]) => t.map((x) => `${x.nodeId} (${x.reason})`).join("; ") || "none";

async function process13(ctx: RunCtx, plan: ActionPlan) {
  setProc(ctx, 13, "Remove objects (auto)");
  const targets = await step(ctx, "model_12 select", "Select objects to remove", () => api.model12SelectRemoval(plan, "targets"), (t) => ({ kind: "text", text: removalText(t) }));
  if (!targets.length) throw new Error("No matching placed object to remove.");
  await execute(ctx, { type: "remove", nodeIds: targets.map((t) => t.nodeId), instruction: "delete" });
}

async function process14(ctx: RunCtx, plan: ActionPlan) {
  setProc(ctx, 14, "Remove an object (with choices)");
  const opts = await step(ctx, "model_12 select", "Find candidate objects", () => api.model12SelectRemoval(plan, "options"), (t) => ({ kind: "text", text: removalText(t) }));
  if (!opts.length) throw new Error("No matching placed object to remove.");
  const i = await choose(ctx, { step: "human select", prompt: "Which one should be removed? (highlighted in the view)", kind: "removal", options: opts.map((t, k) => ({ key: t.nodeId, label: `${k + 1}. ${t.nodeId}`, detail: t.reason, objectId: t.nodeId })) });
  await execute(ctx, { type: "remove", nodeIds: [opts[i].nodeId], instruction: "delete" });
}
