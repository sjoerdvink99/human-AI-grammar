// Session state shared by all authoring processes (2–16), persisted to data/session.json.
import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import type { SceneGraph, Idea, ChatTurn, Suggestion, Pose, SceneOp, Placement, Vec3 } from '../shared/types.js';
import { placedBBox } from '../shared/mesh.js';
import { relationsFor } from '../pipeline/steps.js';
import { getAsset } from './library.js';
import { DATA, SCENE_DIR } from './paths.js';

export interface Session {
  /** every version of scene_graph, oldest first; the last one is current */
  sceneGraphs: SceneGraph[];
  ideas: Idea[]; // manual_ideas + brainstorm_idea notes
  chat: ChatTurn[]; // brainstorm conversation (process 5 loop rounds)
  selectedIdea: Suggestion | null;
  userPose: Pose | null;
}

const FILE = `${DATA}/session.json`;
let session: Session | null = null;

export function baseSceneGraph(): SceneGraph | null {
  const f = `${SCENE_DIR}/scene_graph.json`;
  return existsSync(f) ? (JSON.parse(readFileSync(f, 'utf8')) as SceneGraph) : null;
}

export function getSession(): Session {
  if (session) return session;
  if (existsSync(FILE)) session = JSON.parse(readFileSync(FILE, 'utf8')) as Session;
  else {
    const base = baseSceneGraph();
    session = { sceneGraphs: base ? [base] : [], ideas: [], chat: [], selectedIdea: null, userPose: null };
  }
  return session;
}

export function save() {
  mkdirSync(DATA, { recursive: true });
  writeFileSync(FILE, JSON.stringify(getSession(), null, 1));
}

export function resetSession() {
  session = null;
  const base = baseSceneGraph();
  session = { sceneGraphs: base ? [base] : [], ideas: [], chat: [], selectedIdea: null, userPose: null };
  save();
}

export function currentGraph(): SceneGraph {
  const g = getSession().sceneGraphs.at(-1);
  if (!g) throw new Error('No scene graph yet — run process 1 (npm run prepare-scene) first.');
  return g;
}

/** Keeps placements on the ground or on a supporting real object, inside the location bounds. */
export function groundPlacement(g: SceneGraph, assetSize: Vec3, p: Placement): Placement {
  const pad = 0.3;
  const x = Math.min(g.bounds.max[0] - pad, Math.max(g.bounds.min[0] + pad, p.position[0]));
  const z = Math.min(g.bounds.max[2] - pad, Math.max(g.bounds.min[2] + pad, p.position[2]));
  const scale = Math.min(5, Math.max(0.1, p.scale || 1));
  const y = Math.min(8, Math.max(0, p.position[1] || 0));
  return { ...p, position: [+x.toFixed(2), +y.toFixed(2), +z.toFixed(2)], scale: +scale.toFixed(2), rotationY: +(p.rotationY || 0).toFixed(3) };
}

let counter = Date.now() % 100000;

/** [tool_9 execute] — applies a scene operation and produces the next scene_graph version. */
export function executeScene(op: SceneOp): SceneGraph {
  const s = getSession();
  const g = structuredClone(currentGraph());
  if (op.op === 'add') {
    const asset = getAsset(op.assetId);
    if (!asset) throw new Error(`unknown asset ${op.assetId}`);
    const p = groundPlacement(g, asset.size, op.placement);
    const label = op.label ?? asset.name;
    const id = `virtual_${label.replace(/[^a-z0-9]+/gi, '_').toLowerCase()}_${(counter++).toString(36)}`;
    g.nodes.push({ id, label, kind: 'virtual', assetId: asset.id, position: p.position, rotationY: p.rotationY, scale: p.scale, bbox: placedBBox(asset.size, p.position, p.rotationY, p.scale) });
  } else if (op.op === 'update') {
    const n = g.nodes.find((x) => x.id === op.id);
    if (!n || n.kind !== 'virtual') throw new Error(`no placed virtual object ${op.id}`);
    const asset = getAsset(n.assetId!);
    const p = groundPlacement(g, asset?.size ?? [1, 1, 1], { position: op.position, rotationY: op.rotationY, scale: op.scale, rationale: '' });
    Object.assign(n, { position: p.position, rotationY: p.rotationY, scale: p.scale, bbox: placedBBox(asset?.size ?? [1, 1, 1], p.position, p.rotationY, p.scale) });
  } else {
    const bad = op.ids.filter((id) => !g.nodes.some((n) => n.id === id && n.kind === 'virtual'));
    if (bad.length) throw new Error(`can only remove placed virtual objects; not: ${bad.join(', ')}`);
    g.nodes = g.nodes.filter((n) => !op.ids.includes(n.id));
  }
  g.edges = relationsFor(g.nodes);
  g.version = (s.sceneGraphs.at(-1)?.version ?? 0) + 1;
  s.sceneGraphs.push(g);
  if (s.sceneGraphs.length > 50) s.sceneGraphs.splice(1, s.sceneGraphs.length - 50);
  save();
  return g;
}
