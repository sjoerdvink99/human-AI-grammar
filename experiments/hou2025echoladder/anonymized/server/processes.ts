import { existsSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
import path from "node:path";
import { z } from "zod";
import { ASSETS, ASSET_BY_ID } from "../shared/assets";
import { applyOps, extractRecords, initialScene, matchKey, overlaps, placeAsset, clampToRoom } from "../shared/scene";
import {
  CATEGORIES,
  type Asset,
  type AssetLabel,
  type AssetMatch,
  type AssetQuery,
  type LibraryStatus,
  type ObjectRecord,
  type Proposal,
  type ProposalDraft,
  type ProposalObject,
  type ProposalOp,
  type Scene,
  type Session,
} from "../shared/types";
import { callModel } from "./model";
import { renderAssetPng, renderScenePng } from "./render";

const DATA = path.resolve("data");
mkdirSync(DATA, { recursive: true });
const LABELS_FILE = path.join(DATA, "labels.json");
const STATE_FILE = path.join(DATA, "state.json");

// ───────────────────────── shared state ─────────────────────────

export const library: LibraryStatus = {
  total: ASSETS.length,
  labelled: 0,
  running: false,
  errors: 0,
  labels: existsSync(LABELS_FILE) ? JSON.parse(readFileSync(LABELS_FILE, "utf8")) : {},
};
library.labelled = Object.keys(library.labels).length;

function freshSession(): Session {
  return { scene: initialScene(), instruction: "", drafts: [], proposals: [], renders: {}, matches: {}, busy: null, log: [] };
}
export let session: Session = existsSync(STATE_FILE) ? { ...freshSession(), ...JSON.parse(readFileSync(STATE_FILE, "utf8")), busy: null } : freshSession();

export function save() {
  writeFileSync(STATE_FILE, JSON.stringify({ ...session, busy: null }, null, 1));
}
export function resetSession() {
  session = freshSession();
  save();
}
function log(process: string, step: string, detail?: string) {
  session.log.push({ t: Date.now(), process, step, detail });
  if (session.log.length > 200) session.log.splice(0, session.log.length - 200);
}
function busy(process: string, step: string) {
  session.busy = { process, step };
  log(process, step);
}

async function pool<T>(items: T[], n: number, fn: (t: T) => Promise<void>) {
  const queue = [...items];
  await Promise.all(Array.from({ length: Math.min(n, queue.length) }, async () => {
    while (queue.length) await fn(queue.shift()!);
  }));
}

const Cat = z.enum(CATEGORIES);

// ───────────────────────── process 1: index the asset library ─────────────────────────

const LabelSchema = z.object({
  name: z.string().min(2).max(60),
  category: Cat,
  style: z.string().min(2).max(40),
  colors: z.array(z.string()).min(1).max(5),
  materials: z.array(z.string()).max(5),
  description: z.string().min(10).max(300),
  tags: z.array(z.string()).max(10),
});

/** [model_1 extract]~ : r1 + r2 → r3 */
async function labelAsset(asset: Asset, thumb: string): Promise<AssetLabel> {
  const prompt = `You are cataloguing furniture for an interior-design tool.
The image is a rendering of one furniture asset: a top view on the left and a front view on the right.
Geometry: id ${asset.id}, footprint ${asset.w} cm wide × ${asset.d} cm deep, ${asset.h} cm tall. Catalog category: ${asset.category}.
Part colours used (hex): ${[...new Set(asset.parts.map((p) => p.color))].join(", ")}.

Extract a descriptive label for this asset as JSON:
{"name": short product-like name, "category": one of ${CATEGORIES.join("|")}, "style": e.g. "mid-century", "scandinavian", "industrial", "classic", "modern",
 "colors": plain colour words, "materials": likely materials, "description": one sentence a shopper would search for, "tags": search keywords}`;
  const out = await callModel({ role: "model_1", prompt, schema: LabelSchema, images: [thumb] });
  // the catalog category is authoritative
  return { assetId: asset.id, ...out, category: asset.category };
}

export async function runProcess1(force = false) {
  if (library.running) return;
  library.running = true;
  library.errors = 0;
  if (force) library.labels = {};
  // two passes: the second retries assets whose model call failed or timed out
  for (let pass = 0; pass < 2; pass++) {
    const todo = ASSETS.filter((a) => !library.labels[a.id]);
    library.errors = 0;
    await pool(todo, Number(process.env.LABEL_CONCURRENCY ?? 4), async (asset) => {
      try {
        const thumb = renderAssetPng(asset); // [tool translate] r1 → r2
        library.labels[asset.id] = await labelAsset(asset, thumb);
        library.labelled = Object.keys(library.labels).length;
        writeFileSync(LABELS_FILE, JSON.stringify(library.labels, null, 1));
      } catch (e) {
        library.errors++;
        console.error(`label ${asset.id} failed:`, (e as Error).message);
      }
    });
    if (!library.errors) break;
  }
  library.running = false;
}

// ───────────────────────── process 2: spoken request → proposals ─────────────────────────

const OpSchema = z.discriminatedUnion("op", [
  z.object({
    op: z.literal("add"),
    ref: z.string().min(1).max(12),
    description: z.string().min(3).max(160),
    category: Cat,
    w: z.number().min(10).max(400),
    d: z.number().min(5).max(400),
    x: z.number(),
    y: z.number(),
    rotation: z.number(),
  }),
  z.object({ op: z.literal("move"), id: z.string(), x: z.number(), y: z.number(), rotation: z.number() }),
  z.object({ op: z.literal("remove"), id: z.string() }),
]);
const DraftsSchema = z.object({
  proposals: z.array(z.object({ title: z.string().min(2).max(80), rationale: z.string().max(400), ops: z.array(OpSchema).min(1).max(12) })).min(1).max(4),
});
const ReviewSchema = z.object({
  title: z.string().min(2).max(80),
  caption: z.string().min(5).max(400),
  changes: z.array(z.string()).min(1).max(12),
  issuesFixed: z.array(z.string()).max(10),
  ops: z.array(OpSchema).min(1).max(12),
});

/** Enforce the invariants of r9/r11 in code: known ids, unique refs, integer geometry, positions inside the room. */
export function sanitizeOps(ops: ProposalOp[], scene: Scene): ProposalOp[] {
  const ids = new Set(scene.objects.map((o) => o.id));
  const refs = new Set<string>();
  const out: ProposalOp[] = [];
  for (const op of ops) {
    if (op.op === "add") {
      let ref = op.ref.replace(/[^a-zA-Z0-9_-]/g, "") || "new";
      while (refs.has(ref) || ids.has(ref)) ref += "x";
      refs.add(ref);
      const w = Math.round(op.w), d = Math.round(op.d);
      const c = clampToRoom({ id: ref, assetId: "", x: op.x, y: op.y, rotation: op.rotation, placeholder: { w, d, label: "", category: op.category } }, scene);
      out.push({ ...op, ref, w, d, x: c.x, y: c.y, rotation: c.rotation });
    } else if (ids.has(op.id)) {
      if (op.op === "move") {
        const o = scene.objects.find((s) => s.id === op.id)!;
        const c = clampToRoom({ ...o, x: op.x, y: op.y, rotation: op.rotation }, scene);
        out.push({ ...op, x: c.x, y: c.y, rotation: c.rotation });
      } else out.push(op);
    }
  }
  return out;
}

const COORDS = `Coordinates: centimetres, origin at the north-west corner, x grows east, y grows south. (x, y) is the object's centre.
rotation is degrees clockwise; at rotation 0 an object's back faces north (y=0) and its front faces south. 90 = back to the east wall, 180 = back to the south wall, 270 = back to the west wall.
Allowed operations:
 {"op":"add","ref":"new1","description":"what kind of furniture, style, colour, material","category":"${CATEGORIES.join("|")}","w":cm,"d":cm,"x":cm,"y":cm,"rotation":deg}
 {"op":"move","id":"o3","x":cm,"y":cm,"rotation":deg}
 {"op":"remove","id":"o3"}`;

/** [model_1 generate]~ : r6 + r7 + r8 → r9* */
async function generateProposals(instruction: string, render: string, records: ObjectRecord[], scene: Scene): Promise<ProposalDraft[]> {
  const prompt = `You are an interior layout designer working on a top-down floor plan.
The image is the current room, ${scene.width} × ${scene.depth} cm. Each object shows its id tag.
Objects currently in the room (extracted records):
${JSON.stringify(records)}

${COORDS}

The user said: "${instruction}"

Propose 3 clearly different alternative layouts that satisfy the request. Keep walkways of about 60–90 cm, keep objects inside the room, avoid overlaps (rugs may lie under furniture), and only change what the request needs.
Return {"proposals":[{"title":"short name","rationale":"one or two sentences","ops":[...]}]}`;
  const out = await callModel({ role: "model_1", prompt, schema: DraftsSchema, images: [render] });
  return out.proposals.map((p, i) => ({ id: `p${i + 1}`, title: p.title, rationale: p.rationale, ops: sanitizeOps(p.ops as ProposalOp[], scene) }));
}

/**
 * [model_1 translate]~ : a rendered proposal (visual) → a reviewed proposal record.
 * Process 2: r9 + r10 → r11.  Process 5 (refine): r7_2 + r8_2 + r11 → r11_2.
 */
async function reviewProposal(args: {
  base: Scene;
  draft: { title: string; rationale?: string; caption?: string; ops: ProposalOp[] };
  render: string;
  records?: ObjectRecord[];
  problems: string[];
  refine: boolean;
}): Promise<Omit<Proposal, "id" | "version">> {
  const prompt = `You are checking a proposed furniture layout on a top-down floor plan of a ${args.base.width} × ${args.base.depth} cm room.
The image shows the room ${args.refine ? "with the proposal fully applied using the actual furniture pieces chosen for it (proposal objects outlined in blue)" : "with the proposal applied; new objects are dashed yellow boxes labelled with their ref and description"}.
Proposal "${args.draft.title}": ${args.draft.rationale ?? args.draft.caption ?? ""}
Operations (relative to the original room):
${JSON.stringify(args.draft.ops)}
${args.records ? `\nObject records of the room with the proposal applied:\n${JSON.stringify(args.records)}\n` : ""}
Automatically detected problems: ${args.problems.length ? args.problems.join("; ") : "none"}

${COORDS}

Look at the rendering. Translate it into a final, corrected proposal record: fix overlaps, objects blocking each other, objects facing the wrong way or floating away from walls they should touch, keeping the intent.
Keep refs of added objects unchanged where possible.
Return {"title":"...","caption":"one or two sentences for the user","changes":["plain-language list of each change"],"issuesFixed":["what you corrected, empty if nothing"],"ops":[...]}`;
  const out = await callModel({ role: "model_1", prompt, schema: ReviewSchema, images: [args.render] });
  return { ...out, ops: sanitizeOps(out.ops as ProposalOp[], args.base) };
}

function problemsOf(scene: Scene): string[] {
  return overlaps(scene).map((p) => `${p.a} overlaps ${p.b}`);
}

export async function runProcess2(instruction: string) {
  if (session.busy) throw new Error("busy");
  const P = "2 request→proposals";
  try {
    session.error = undefined;
    session.instruction = instruction; // r6
    const scene = session.scene; // r4_1
    busy(P, "tool translate: render room (r7)");
    const r7 = renderScenePng(scene, "room");
    session.sceneRender = r7.url;
    busy(P, "tool extract: object records (r8)");
    const r8 = extractRecords(scene);
    busy(P, "model_1 generate: layout proposals (r9)");
    const drafts = await generateProposals(instruction, r7.file, r8, scene);
    session.drafts = drafts;
    session.proposals = [];
    session.matches = {};
    session.renders = {};
    busy(P, "tool translate: render proposals (r10)");
    const r10 = Object.fromEntries(
      drafts.map((d) => {
        const applied = applyOps(scene, d.ops, { mark: true });
        // tag placeholders with their refs so the model can read them
        return [d.id, { ...renderScenePng(applied, `draft-${d.id}`, d.title), problems: problemsOf(applied) }];
      }),
    );
    session.renders = Object.fromEntries(Object.entries(r10).map(([k, v]) => [k, v.url]));
    busy(P, "model_1 translate: review proposals (r11)");
    const reviewed = await Promise.all(
      drafts.map(async (d) => {
        try {
          const r = await reviewProposal({ base: scene, draft: d, render: r10[d.id].file, problems: r10[d.id].problems, refine: false });
          return { id: d.id, version: 1, ...r } as Proposal;
        } catch (e) {
          log(P, `review ${d.id} failed, keeping draft`, (e as Error).message);
          return { id: d.id, version: 1, title: d.title, caption: d.rationale, changes: d.ops.map(describeOp), issuesFixed: [], ops: d.ops } as Proposal;
        }
      }),
    );
    session.proposals = reviewed;
    session.busy = null;
    save();
    void runProcess3(reviewed.map((p) => p.id));
  } catch (e) {
    session.error = (e as Error).message;
    log(P, "failed", session.error);
    session.busy = null;
    save();
  }
}

function describeOp(op: ProposalOp): string {
  if (op.op === "add") return `Add ${op.description}`;
  if (op.op === "move") return `Move ${op.id} to (${op.x}, ${op.y}), rotation ${op.rotation}°`;
  return `Remove ${op.id}`;
}

// ───────────────────────── process 3: retrieve furniture for added objects ─────────────────────────

const QuerySchema = z.object({
  category: Cat,
  style: z.string().max(40),
  colors: z.array(z.string()).max(5),
  materials: z.array(z.string()).max(5),
  keywords: z.array(z.string()).max(10),
  maxWidth: z.number().positive(),
  maxDepth: z.number().positive(),
});
const MatchSchema = z.object({ assetId: z.string(), reason: z.string().max(300) });

/** [tool select] : r11* → r12 (each added object) */
function selectObjects(proposal: Proposal): ProposalObject[] {
  return proposal.ops.filter((o): o is Extract<ProposalOp, { op: "add" }> => o.op === "add").map(({ op: _op, ...rest }) => rest);
}

/** [model_1 generate]~ : r12 → r13 */
async function generateQuery(obj: ProposalObject): Promise<AssetQuery> {
  const prompt = `Write a furniture search query for this object that a layout proposal wants to add to a room:
${JSON.stringify(obj)}
(w and d are the intended footprint in cm.)
Return {"category":"${CATEGORIES.join("|")}","style":"...","colors":[...],"materials":[...],"keywords":[...],"maxWidth":cm,"maxDepth":cm}
maxWidth/maxDepth: the largest footprint that would still fit the intended spot (allow ~20% slack).`;
  const q = await callModel({ role: "model_1", prompt, schema: QuerySchema });
  return { ...q, maxWidth: Math.max(q.maxWidth, obj.w), maxDepth: Math.max(q.maxDepth, obj.d) };
}

/** [model_3 match] : r13 + r3* + r1* → r14 */
async function matchAsset(query: AssetQuery): Promise<{ assetId: string; reason: string }> {
  const pool = ASSETS.filter((a) => a.category === query.category);
  const candidates = (pool.length ? pool : ASSETS).map((a) => {
    const l = library.labels[a.id];
    return { assetId: a.id, w: a.w, d: a.d, h: a.h, ...(l ? { name: l.name, style: l.style, colors: l.colors, materials: l.materials, description: l.description, tags: l.tags } : { note: "not yet labelled" }) };
  });
  const prompt = `Match a furniture search query to the single best asset in a catalog.
Query: ${JSON.stringify(query)}
Catalog entries (dimensions in cm):
${JSON.stringify(candidates)}
Prefer assets that fit within maxWidth × maxDepth (either orientation), then style, colour and material agreement.
Return {"assetId":"one id from the catalog","reason":"short justification"}`;
  const out = await callModel({ role: "model_3", prompt, schema: MatchSchema });
  if (candidates.some((c) => c.assetId === out.assetId)) return out;
  // enforce: r14 must be an asset from r1 — fall back to the closest footprint
  const best = [...candidates].sort((x, y) => Math.abs(x.w - query.maxWidth) + Math.abs(x.d - query.maxDepth) - (Math.abs(y.w - query.maxWidth) + Math.abs(y.d - query.maxDepth)))[0];
  return { assetId: best.assetId, reason: `model answered an unknown id; closest footprint chosen` };
}

export async function runProcess3(proposalIds: string[]) {
  const jobs: { p: Proposal; obj: ProposalObject }[] = [];
  for (const id of proposalIds) {
    const p = session.proposals.find((x) => x.id === id);
    if (!p) continue;
    for (const obj of selectObjects(p)) {
      const key = matchKey(p.id, obj.ref);
      session.matches[key] = { proposalId: p.id, ref: obj.ref, status: "pending" };
      jobs.push({ p, obj });
    }
  }
  await pool(jobs, 4, async ({ p, obj }) => {
    const key = matchKey(p.id, obj.ref);
    const m: AssetMatch = session.matches[key];
    try {
      m.status = "querying";
      m.query = await generateQuery(obj);
      m.status = "matching";
      const r = await matchAsset(m.query);
      m.assetId = r.assetId;
      m.reason = r.reason;
      m.status = "done";
    } catch (e) {
      m.status = "error";
      m.error = (e as Error).message;
    }
  });
  save();
}

// ───────────────────────── process 4: preview (no state change) ─────────────────────────
// [human select] r15 → [tool execute]: the client overlays applyOps(scene, proposal) as a ghost. Nothing is stored.

// ───────────────────────── process 5: refine a proposal ─────────────────────────

export async function runProcess5(proposalId: string) {
  if (session.busy) throw new Error("busy");
  const P = "5 refine";
  const p = session.proposals.find((x) => x.id === proposalId); // r16
  if (!p) throw new Error("unknown proposal");
  try {
    session.error = undefined;
    busy(P, `tool translate: render ${p.id} applied (r7_2)`);
    const applied = applyOps(session.scene, p.ops, { proposalId: p.id, matches: session.matches, mark: true });
    const r7 = renderScenePng(applied, `refine-${p.id}`, p.title);
    busy(P, "tool extract: object records (r8_2)");
    const r8 = extractRecords(applied);
    busy(P, `model_1 translate: refined proposal (r11_${p.version + 1})`);
    const r = await reviewProposal({ base: session.scene, draft: p, render: r7.file, records: r8, problems: problemsOf(applied), refine: true });
    const next: Proposal = { id: p.id, version: p.version + 1, ...r };
    session.proposals = session.proposals.map((x) => (x.id === p.id ? next : x));
    session.renders[p.id] = r7.url;
    session.busy = null;
    save();
    // new or changed added objects need assets again
    const before = new Map(selectObjects(p).map((o) => [o.ref, o]));
    for (const o of selectObjects(next)) {
      const old = before.get(o.ref);
      if (!old || old.description !== o.description || old.category !== o.category) delete session.matches[matchKey(p.id, o.ref)];
    }
    const stale = selectObjects(next).filter((o) => !session.matches[matchKey(p.id, o.ref)]?.assetId);
    if (stale.length) void runProcess3([p.id]);
  } catch (e) {
    session.error = (e as Error).message;
    log(P, "failed", session.error);
    session.busy = null;
    save();
  }
}

// ───────────────────────── process 6: apply a proposal ─────────────────────────

/** [human select] r17 → [tool execute] → r4_2 */
export function runProcess6(proposalId: string) {
  const p = session.proposals.find((x) => x.id === proposalId);
  if (!p) throw new Error("unknown proposal");
  const pending = selectObjects(p).filter((o) => !session.matches[matchKey(p.id, o.ref)]?.assetId);
  if (pending.length) throw new Error(`still finding furniture for: ${pending.map((o) => o.ref).join(", ")}`);
  const next = applyOps(session.scene, p.ops, { proposalId: p.id, matches: session.matches, requireAssets: true });
  session.scene = { ...next, version: session.scene.version + 1 };
  // the proposals were made against the old room; they are consumed
  session.proposals = [];
  session.drafts = [];
  session.renders = {};
  session.matches = {};
  log("6 apply", `applied ${p.id} "${p.title}"`);
  save();
}

// ───────────────────────── process 7 / 8: direct edits ─────────────────────────

/** [human modify] r18 → r4_3: the client sends the edited object (or deletion). */
export function runProcess7(edit: { id: string; x?: number; y?: number; rotation?: number; remove?: boolean }) {
  const s = session.scene;
  const objects = edit.remove
    ? s.objects.filter((o) => o.id !== edit.id)
    : s.objects.map((o) => (o.id === edit.id ? clampToRoom({ ...o, x: edit.x ?? o.x, y: edit.y ?? o.y, rotation: edit.rotation ?? o.rotation }, s) : o));
  session.scene = { ...s, objects, version: s.version + 1 };
  save();
}

/** [tool execute] r22 → r4_4 */
export function runProcess8(assetId: string) {
  if (!ASSET_BY_ID[assetId]) throw new Error("unknown asset");
  session.scene = placeAsset(session.scene, assetId);
  log("8 catalog", `placed ${assetId}`);
  save();
}
