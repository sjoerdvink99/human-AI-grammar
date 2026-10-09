// Voice-command pipelines (processes 8–14). The transcript (model_5 output) arrives from the client;
// model_7's action plan selects the branch: create → P8/P9, retrieve → P10, update → P11/P12, remove → P13/P14.
import type { Job, JobStep, Mode, ActionPlan, Asset, Placement, PoseUpdate, RemovalSet, Vec3 } from '../shared/types.js';
import * as A from './agents.js';
import { currentGraph, executeScene, getSession } from './store.js';
import { listLibrary, matchAsset, saveGenerated, getAsset } from './library.js';
import { validateSvg, rasterize, savePng, saveSvg, extractForeground, flattenForModel } from './vision.js';

type Choice = { index: number } | { regenerate: true } | { cancel: true };
interface Internal { job: Job; resolve?: (c: Choice) => void }
const jobs = new Map<string, Internal>();

export function getJob(id: string) { return jobs.get(id)?.job; }

export function choose(id: string, c: Choice) {
  const j = jobs.get(id);
  if (!j?.resolve) throw new Error('job is not waiting for a choice');
  const r = j.resolve; j.resolve = undefined; r(c);
}

class Cancelled extends Error {}

async function step<T>(job: Job, key: string, title: string, fn: () => Promise<T> | T, show?: (v: T) => unknown): Promise<T> {
  const s: JobStep = { key, title, status: 'running' };
  job.steps.push(s);
  try {
    const v = await fn();
    s.status = 'done';
    s.output = show ? show(v) : v;
    return v;
  } catch (e) {
    s.status = 'error'; s.error = (e as Error).message;
    throw e;
  }
}

/** Human selection with regeneration for generative (~) steps. */
async function humanSelect<T>(it: Internal, kind: NonNullable<Job['awaiting']>['kind'], title: string, produce: () => Promise<T[]>): Promise<T> {
  for (;;) {
    const options = await produce();
    if (!options.length) throw new Error('no options were produced');
    it.job.status = 'awaiting';
    it.job.awaiting = { kind, options };
    const s: JobStep = { key: 'human select', title, status: 'running' };
    it.job.steps.push(s);
    const c = await new Promise<Choice>((res) => (it.resolve = res));
    it.job.awaiting = undefined;
    it.job.status = 'running';
    if ('cancel' in c) { s.status = 'skipped'; throw new Cancelled('cancelled by user'); }
    if ('regenerate' in c) { s.status = 'skipped'; s.output = 'regenerate'; continue; }
    const chosen = options[c.index];
    if (chosen === undefined) { s.status = 'error'; throw new Error('invalid option'); }
    s.status = 'done'; s.output = { index: c.index };
    return chosen;
  }
}

/** Tolerates individual failures among parallel generative calls; fails only if all fail. */
async function settleAll<T>(ps: Promise<T>[]): Promise<T[]> {
  const rs = await Promise.allSettled(ps);
  const ok = rs.filter((r) => r.status === "fulfilled").map((r) => (r as PromiseFulfilledResult<Awaited<T>>).value as T);
  if (!ok.length) throw new Error((rs[0] as PromiseRejectedResult).reason?.message ?? 'all candidates failed');
  return ok;
}

export function startCommand(request: string, mode: Mode): Job {
  if (mode === 'manual') throw new Error('Voice commands need AI-assisted or AI-decided mode.');
  const job: Job = { id: Math.random().toString(36).slice(2, 10), kind: 'command', mode, status: 'running', steps: [], request };
  const it: Internal = { job };
  jobs.set(job.id, it);
  job.steps.push({ key: 'model_5 translate', title: 'Speech transcription', status: 'done', output: request });
  run(it, request, mode).then(
    (result) => { job.status = 'done'; job.result = result; },
    (e) => { job.status = e instanceof Cancelled ? 'done' : 'error'; job.error = (e as Error).message; },
  );
  return job;
}

async function run(it: Internal, request: string, mode: Mode) {
  const job = it.job;
  const assisted = mode === 'assisted';
  const g = currentGraph();
  const pose = getSession().userPose;
  // P8 keeps user_pose in model_7's state; P9/P10 drop it after transcription — follow the decided branch's state.
  const plan = await step(job, 'model_7 assign', 'Action Plan agent', () => A.actionPlan(g, request, assisted ? null : pose, listLibrary()));
  job.kind = plan.action;

  if (plan.action === 'create') return create(it, plan, assisted);
  if (plan.action === 'retrieve') return retrieve(it, plan, assisted);
  if (plan.action === 'update') return update(it, plan, assisted);
  return remove(it, plan, assisted);
}

async function generateCandidate(plan: ActionPlan, boosted: string, gen: (typeof A.GENERATORS)[number], job: Job, tag: string): Promise<Asset> {
  const stamp = `${Date.now().toString(36)}_${gen.id}`;
  const svg = await step(job, 'model_9 generate', `Reference image ${tag}`, async () => validateSvg(await A.generateImage(boosted, gen)), () => undefined);
  const ref = saveSvg(svg, `ref_${stamp}`);
  job.steps.at(-1)!.output = { image: ref.url };
  const fg = await step(job, 'model_10 extract', `Foreground ${tag}`, () => {
    const f = extractForeground(rasterize(svg));
    return { pub: savePng(f, `fg_${stamp}`), flat: savePng(flattenForModel(f), `fgflat_${stamp}`) };
  }, (v) => ({ image: v.pub.url }));
  const mesh = await step(job, 'model_11 translate', `3D mesh ${tag}`, () => A.imageToMesh(fg.flat.path, plan), (m) => ({ parts: m.parts.length }));
  return {
    id: `gen_${mesh.name.replace(/[^a-z0-9]+/g, '_')}_${stamp}`, name: mesh.name, description: plan.object_description, source: 'generated',
    parts: mesh.parts, size: A.assetSize(mesh.parts), referenceImage: ref.url, foregroundImage: fg.pub.url, createdAt: new Date().toISOString(),
  };
}

async function create(it: Internal, plan: ActionPlan, assisted: boolean) {
  const job = it.job;
  const assetPrompt = await step(job, 'tool_9 extract', 'Asset prompt', () => A.assetPromptFrom(plan));
  const boosted = await step(job, 'model_8 expand', 'Prompt boosting', () => A.boostPrompt(assetPrompt));
  let mesh: Asset;
  if (!assisted) {
    mesh = await generateCandidate(plan, boosted, A.GENERATORS[0], job, '');
  } else {
    mesh = await humanSelect(it, 'mesh', 'Choose a generated mesh', () =>
      settleAll(A.GENERATORS.map((gen) => generateCandidate(plan, boosted, gen, job, `(generator ${gen.id})`))));
  }
  saveGenerated(mesh);
  const g = currentGraph();
  const placement: Placement = !assisted
    ? await step(job, 'model_12 generate', 'Assembly agent: placement', () => A.placeObject(g, plan, mesh))
    : await humanSelect(it, 'placement', 'Choose an arrangement', () =>
        step(job, 'model_12 generate', 'Assembly agent ×3: placement options', () => settleAll([0, 1, 2].map((v) => A.placeObject(g, plan, mesh, v))))
          .then((ps) => ps.map((p) => ({ ...p, assetId: mesh.id }))));
  return step(job, 'tool_9 execute', 'Place in AR scene', () => executeScene({ op: 'add', assetId: mesh.id, placement, label: mesh.name }), (g2) => ({ version: g2.version }));
}

async function retrieve(it: Internal, plan: ActionPlan, assisted: boolean) {
  const job = it.job;
  const mesh = await step(job, 'tool_8 match', 'Retrieve library asset', () => {
    const a = matchAsset(plan);
    if (!a) throw new Error(`No library asset matches "${plan.object_description}"`);
    return a;
  }, (a) => ({ id: a.id, name: a.name }));
  const g = currentGraph();
  const placement: Placement = !assisted
    ? await step(job, 'model_12 generate', 'Assembly agent: placement', () => A.placeObject(g, plan, mesh))
    : await humanSelect(it, 'placement', 'Choose an arrangement', () =>
        step(job, 'model_12 generate', 'Assembly agent ×3: placement options', () => settleAll([0, 1, 2].map((v) => A.placeObject(g, plan, mesh, v))))
          .then((ps) => ps.map((p) => ({ ...p, assetId: mesh.id }))));
  return step(job, 'tool_9 execute', 'Place in AR scene', () => executeScene({ op: 'add', assetId: mesh.id, placement, label: mesh.name }), (g2) => ({ version: g2.version }));
}

function sizes(): Record<string, Vec3> {
  const out: Record<string, Vec3> = {};
  for (const n of currentGraph().nodes) if (n.kind === 'virtual') out[n.id] = getAsset(n.assetId!)?.size ?? [1, 1, 1];
  return out;
}

async function update(it: Internal, plan: ActionPlan, assisted: boolean) {
  const job = it.job;
  const g = currentGraph();
  const u: PoseUpdate = !assisted
    ? await step(job, 'model_12 generate', 'Assembly agent: pose update', () => A.poseUpdate(g, plan, sizes()))
    : await humanSelect(it, 'pose', 'Choose a new pose', () =>
        step(job, 'model_12 generate', 'Assembly agent ×3: pose options', () => settleAll([0, 1, 2].map((v) => A.poseUpdate(g, plan, sizes(), v)))));
  return step(job, 'tool_9 execute', 'Apply pose', () => executeScene({ op: 'update', id: u.target_id, position: u.position, rotationY: u.rotationY, scale: u.scale }), (g2) => ({ version: g2.version }));
}

async function remove(it: Internal, plan: ActionPlan, assisted: boolean) {
  const job = it.job;
  const g = currentGraph();
  const r: RemovalSet = !assisted
    ? await step(job, 'model_12 select', 'Assembly agent: removal targets', () => A.selectRemoval(g, plan))
    : await humanSelect(it, 'removal', 'Choose what to remove', () =>
        step(job, 'model_12 select', 'Assembly agent ×3: removal options', () => settleAll([0, 1, 2].map((v) => A.selectRemoval(g, plan, v))))
          .then(dedupeRemovals));
  return step(job, 'tool_9 execute', 'Delete from scene', () => executeScene({ op: 'remove', ids: r.target_ids }), (g2) => ({ version: g2.version }));
}

function dedupeRemovals(rs: RemovalSet[]): RemovalSet[] {
  const seen = new Set<string>();
  return rs.filter((r) => { const k = [...r.target_ids].sort().join(','); if (seen.has(k)) return false; seen.add(k); return true; });
}
