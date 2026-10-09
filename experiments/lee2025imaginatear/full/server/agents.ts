// Language-model actors of the design. One prompt + schema per operation; prompts are built only from
// the representations present in the state preceding each step.
import type { SceneGraph, Pose, ActionPlan, Placement, PoseUpdate, RemovalSet, ChatTurn, Asset, Vec3, MeshPart } from '../shared/types.js';
import { describeNode, placedBBox, nodeFootprintOverlap, sanitizeParts, assetSize } from '../shared/mesh.js';
import { callModel } from './model.js';

const COORDS = 'Coordinates are meters: x grows to the east, z grows to the south (north = -z), y is up, ground is y=0. rotationY is radians about the vertical axis (0 = object front faces south/+z).';

export function sceneContext(g: SceneGraph, pose?: Pose | null): string {
  const lines = [
    `Location: ${g.location}. Walkable bounds x ${g.bounds.min[0]}..${g.bounds.max[0]}, z ${g.bounds.min[2]}..${g.bounds.max[2]}.`,
    COORDS,
    'Objects (real = scanned, cannot be changed; virtual = placed by users):',
    ...g.nodes.map((n) => '- ' + describeNode(n)),
    'Relations: ' + g.edges.filter((e) => e.relation !== 'near' || true).slice(0, 80).map((e) => `${e.from} ${e.relation} ${e.to}`).join('; '),
  ];
  if (pose) {
    const fx = -Math.sin(pose.yaw), fz = -Math.cos(pose.yaw);
    lines.push(`User (phone) stands at x=${pose.position[0].toFixed(1)}, z=${pose.position[2].toFixed(1)} looking toward direction (dx=${fx.toFixed(2)}, dz=${fz.toFixed(2)}).`);
  }
  return lines.join('\n');
}

const vec3 = { type: 'array', items: { type: 'number' }, minItems: 3, maxItems: 3 };
const suggestion = { type: 'object', properties: { title: { type: 'string' }, detail: { type: 'string' } }, required: ['title', 'detail'] };

// ------------------------------------------------------------------ model_6 Brainstorming agent
const BRAINSTORM_SYSTEM =
  'You are the Brainstorming agent of a mobile AR authoring app used outdoors. You propose ideas for virtual 3D objects or small installations to add to the real location. ' +
  'Every idea must be environment-aware: refer to concrete scanned objects and spaces from the scene graph, and be buildable from a few virtual objects. Be concise and concrete.';

/** [model_6 generate]~ scene_graph_1 + brainstorm_request_1 → brainstorm_idea_1 (AI-decided: one idea). */
export async function brainstormIdea(g: SceneGraph, request: string) {
  const r = await callModel<{ title: string; detail: string }>({
    role: 'model_6',
    system: BRAINSTORM_SYSTEM,
    prompt: `${sceneContext(g)}\n\nUser request: "${request}"\n\nDecide on ONE idea that best answers the request. Title ≤ 8 words, detail ≤ 40 words naming where it goes.`,
    schema: { ...suggestion, examples: [{ title: 'Reading nook by the fountain', detail: 'Place two benches and a lamp next to fountain_1.' }] },
  });
  if (!r?.title) throw new Error('brainstorm idea is empty');
  return { title: r.title.slice(0, 80), detail: (r.detail ?? '').slice(0, 400) };
}

/** [model_6 generate]~ scene_graph_1 + brainstorm_request_2 (+ earlier rounds) → brainstorm_suggestions_1. */
export async function brainstormSuggestions(g: SceneGraph, chat: ChatTurn[], request: string) {
  const history = chat.map((t) => `${t.role === 'user' ? 'User' : 'Agent'}: ${t.text}${t.suggestions ? ' [suggested: ' + t.suggestions.map((s) => s.title).join(' | ') + ']' : ''}`).join('\n');
  const r = await callModel<{ reply: string; suggestions: { title: string; detail: string }[] }>({
    role: 'model_6',
    system: BRAINSTORM_SYSTEM + ' You are in a conversation: respond to the latest message, build on earlier rounds, and offer 3 distinct options the user can choose from.',
    prompt: `${sceneContext(g)}\n\nConversation so far:\n${history || '(none)'}\n\nUser: "${request}"\n\nReply in ≤ 2 sentences and give exactly 3 suggestions (title ≤ 8 words, detail ≤ 40 words).`,
    schema: {
      type: 'object',
      properties: { reply: { type: 'string' }, suggestions: { type: 'array', items: suggestion, minItems: 2, maxItems: 4 } },
      required: ['reply', 'suggestions'],
      examples: [{ reply: 'Here are some options.', suggestions: [{ title: 'Idea A', detail: 'A' }, { title: 'Idea B', detail: 'B' }, { title: 'Idea C', detail: 'C' }] }],
    },
  });
  const suggestions = (r.suggestions ?? []).filter((s) => s?.title).slice(0, 4);
  if (!suggestions.length) throw new Error('brainstorm agent returned no suggestions');
  return { reply: String(r.reply ?? ''), suggestions };
}

// ------------------------------------------------------------------ model_7 Action Plan agent
/**
 * [model_7 assign] scene_graph + (user_pose) + *_request → action_plan.
 * The library catalogue is included so the agent can mark a request for retrieval (process 10).
 */
export async function actionPlan(g: SceneGraph, request: string, pose: Pose | null, catalogue: Asset[]): Promise<ActionPlan> {
  const virtual = g.nodes.filter((n) => n.kind === 'virtual');
  const r = await callModel<ActionPlan>({
    role: 'model_7',
    system:
      'You are the Action Plan agent of an AR authoring app. You turn a spoken request into a structured plan. ' +
      'action = "create" for a new object that must be generated; "retrieve" when the request names an object that exists in the asset library (preset or previously generated) or says to reuse one; ' +
      '"update" to move/rotate/scale existing virtual objects; "remove" to delete virtual objects. Only virtual objects can be updated or removed.',
    prompt:
      `${sceneContext(g, pose)}\n\nAsset library:\n${catalogue.map((a) => `- ${a.id}: ${a.name} (${a.source}) — ${a.description}`).join('\n')}\n\n` +
      `Request: "${request}"\n\n` +
      `Fill the plan. object_description: for create, a short visual description of ONE object to generate (no location words); for retrieve, the library asset's name. ` +
      `library_asset_id: the matching library id for retrieve, else null. target_ids: ids of virtual objects for update/remove (empty otherwise). ` +
      `placement_hint: where/how the object should end up, expressed relative to named scene objects${pose ? ' and with any user-relative words ("here", "in front of me") resolved to world coordinates' : ''}.`,
    schema: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['create', 'retrieve', 'update', 'remove'] },
        summary: { type: 'string' },
        object_description: { type: 'string' },
        library_asset_id: { type: ['string', 'null'] },
        quantity: { type: 'integer', minimum: 1, maximum: 10 },
        target_ids: { type: 'array', items: { type: 'string' } },
        placement_hint: { type: 'string' },
      },
      required: ['action', 'summary', 'object_description', 'library_asset_id', 'quantity', 'target_ids', 'placement_hint'],
      examples: [{ action: 'create', summary: 'Create a red bench', object_description: 'red bench', library_asset_id: null, quantity: 1, target_ids: [], placement_hint: 'next to the fountain' }],
    },
  });
  if (!['create', 'retrieve', 'update', 'remove'].includes(r.action)) throw new Error(`invalid action "${r.action}"`);
  const ids = new Set(virtual.map((n) => n.id));
  r.target_ids = (r.target_ids ?? []).filter((id) => ids.has(id));
  if ((r.action === 'update' || r.action === 'remove') && !r.target_ids.length && !virtual.length)
    throw new Error('There are no placed virtual objects to change yet.');
  r.quantity = Math.max(1, Math.min(10, Math.round(r.quantity || 1)));
  r.library_asset_id = r.action === 'retrieve' ? r.library_asset_id : null;
  return r;
}

// ------------------------------------------------------------------ tool_9 extract
/** [tool_9 extract] action_plan → asset_prompt (deterministic). */
export function assetPromptFrom(plan: ActionPlan): string {
  const d = plan.object_description.trim();
  if (!d) throw new Error('action plan has no object description');
  return d;
}

// ------------------------------------------------------------------ model_8 prompt booster
/** [model_8 expand]~ asset_prompt → boosted_prompt. */
export async function boostPrompt(assetPrompt: string): Promise<string> {
  const r = await callModel<{ boosted_prompt: string }>({
    role: 'model_8',
    system: 'You expand short object descriptions into rich prompts for a text-to-image model whose output is turned into a 3D model. Describe a single, complete, isolated object: shape, parts, materials, colours, proportions. Always ask for a 3/4 front view, centred, on a plain uniform light-grey background, no ground, no shadow, no text, no other objects.',
    prompt: `Object: "${assetPrompt}". Write the boosted prompt (≤ 80 words).`,
    schema: { type: 'object', properties: { boosted_prompt: { type: 'string' } }, required: ['boosted_prompt'], examples: [{ boosted_prompt: `A ${assetPrompt}, 3/4 view, plain light grey background` }] },
  });
  if (!r.boosted_prompt?.trim()) throw new Error('empty boosted prompt');
  return r.boosted_prompt.trim();
}

// ------------------------------------------------------------------ model_9 text-to-image
export const GENERATORS = [
  { id: 'A', style: 'clean flat-shaded vector illustration with soft gradients' },
  { id: 'B', style: 'stylised low-poly look made of faceted polygons' },
  { id: 'C', style: 'playful cartoon style with bold dark outlines' },
];
/** [model_9 generate]~ boosted_prompt → reference_image (SVG drawing; text-to-image stand-in). */
export async function generateImage(boosted: string, generator = GENERATORS[0]): Promise<string> {
  const text = await callModel<string>({
    role: 'model_9',
    system: `You are a text-to-image generator (generator ${generator.id}) that outputs images as standalone SVG documents and nothing else. Style: ${generator.style}.`,
    prompt:
      `${boosted}\n\nDraw it as one SVG document: <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">. ` +
      `First element: <rect width="512" height="512" fill="#eeeeee"/> as the plain background. The object is centred, fills about 70% of the canvas, and does not touch the border. ` +
      `Keep it under 6000 characters. No text, no scripts, no external images, no ground shadow. Reply with the SVG only.`,
    text: true,
    schema: { examples: ['<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><rect width="512" height="512" fill="#eeeeee"/><rect x="156" y="156" width="200" height="200" fill="#c33"/></svg>'] },
    timeoutMs: 180_000,
  });
  const m = text.match(/<svg[\s\S]*<\/svg>/i);
  if (!m) throw new Error('text-to-image output contained no SVG');
  return m[0];
}

// ------------------------------------------------------------------ model_11 image-to-3D
/** [model_11 translate] foreground_image (+ action_plan for real-world scale) → generated_mesh. */
export async function imageToMesh(foregroundPath: string, plan: ActionPlan): Promise<{ name: string; parts: MeshPart[] }> {
  const part = {
    type: 'object',
    properties: { shape: { type: 'string', enum: ['box', 'sphere', 'cylinder', 'cone', 'torus'] }, size: vec3, position: vec3, rotation: vec3, color: { type: 'string', pattern: '^#[0-9a-fA-F]{6}$' } },
    required: ['shape', 'size', 'position', 'color'],
  };
  const r = await callModel<{ name: string; parts: unknown[] }>({
    role: 'model_11',
    system:
      'You are a single-image-to-3D reconstruction model. From one object image you reconstruct a textured 3D mesh as a composition of coloured primitives. ' +
      'Units are meters, origin at the bottom centre, y up, the object front faces +z. ' +
      'size semantics: box [width, height, depth]; sphere [diameter x, y, z]; cylinder and cone [diameter, height, diameter] (axis along y before rotation); torus [outer diameter, tube diameter, unused] (ring lies in the x-y plane before rotation). ' +
      'position is the primitive centre. rotation is XYZ Euler radians. Colours sampled from the image.',
    prompt:
      `The image shows: ${plan.object_description}. Real-world scale: choose plausible dimensions in meters for this object. ` +
      `Reconstruct it with 4 to 30 primitives that reproduce its silhouette, proportions, parts and colours as seen in the image.`,
    schema: {
      type: 'object',
      properties: { name: { type: 'string' }, parts: { type: 'array', items: part, minItems: 1, maxItems: 40 } },
      required: ['name', 'parts'],
      examples: [{ name: plan.object_description, parts: [{ shape: 'box', size: [1, 1, 1], position: [0, 0.5, 0], color: '#cc3333' }] }],
    },
    images: [foregroundPath],
    timeoutMs: 180_000,
  });
  return { name: String(r.name || plan.object_description).slice(0, 40).toLowerCase(), parts: sanitizeParts(r.parts) };
}

// ------------------------------------------------------------------ model_12 Assembly agent
export const ARRANGEMENT_VARIANTS = [
  'Choose the most natural, conventional arrangement.',
  'Choose a clearly different arrangement that relates the object to a different existing object than the obvious choice.',
  'Choose a bolder, more creative arrangement (different area, orientation or scale) that still respects the request.',
];

const ASSEMBLY_SYSTEM =
  'You are the Assembly agent of an AR authoring app. You decide 3D arrangements of virtual objects in a scanned outdoor location using the scene graph. ' +
  'Objects stand on the ground (y=0) unless deliberately placed on top of a real object (then y = that object\'s top). Do not intersect other objects; keep 0.3 m clearance; stay within bounds. ' +
  COORDS;

function freeSpot(g: SceneGraph, size: Vec3, p: Placement, ignoreId?: string): Placement {
  const collides = (pos: Vec3) => {
    const bb = placedBBox(size, pos, p.rotationY, p.scale);
    return g.nodes.some((n) => n.id !== ignoreId && n.bbox.max[1] > pos[1] + 0.05 && n.bbox.min[1] < bb.max[1] && nodeFootprintOverlap(bb, n.bbox, 0.15) && !(pos[1] > 0.05 && Math.abs(n.bbox.max[1] - pos[1]) < 0.3));
  };
  if (!collides(p.position)) return p;
  for (let r = 0.5; r <= 4; r += 0.5)
    for (let a = 0; a < 16; a++) {
      const pos: Vec3 = [p.position[0] + Math.cos((a / 16) * 2 * Math.PI) * r, p.position[1], p.position[2] + Math.sin((a / 16) * 2 * Math.PI) * r];
      if (Math.abs(pos[0]) < g.bounds.max[0] - 0.3 && Math.abs(pos[2]) < g.bounds.max[2] - 0.3 && !collides(pos))
        return { ...p, position: pos.map((v) => +v.toFixed(2)) as Vec3, rationale: p.rationale + ' (nudged to avoid overlap)' };
    }
  return p;
}

const placementSchema = {
  type: 'object',
  properties: { position: vec3, rotationY: { type: 'number' }, scale: { type: 'number', minimum: 0.1, maximum: 5 }, rationale: { type: 'string' } },
  required: ['position', 'rotationY', 'scale', 'rationale'],
  examples: [{ position: [2, 0, 4], rotationY: 0, scale: 1, rationale: 'Open space south of the fountain.' }],
};

/** [model_12 generate]~ scene_graph + action_plan + generated/chosen/retrieved mesh → placement_plan / placement_options. */
export async function placeObject(g: SceneGraph, plan: ActionPlan, mesh: Asset, variant?: number): Promise<Placement> {
  const r = await callModel<Placement>({
    role: 'model_12',
    system: ASSEMBLY_SYSTEM,
    prompt:
      `${sceneContext(g)}\n\nAction plan: ${JSON.stringify({ summary: plan.summary, placement_hint: plan.placement_hint, quantity: plan.quantity })}\n` +
      `New object: "${mesh.name}" with unscaled size w=${mesh.size[0]} h=${mesh.size[1]} d=${mesh.size[2]} m.\n` +
      `${variant !== undefined ? ARRANGEMENT_VARIANTS[variant] + '\n' : ''}Return position (bottom centre), rotationY, uniform scale (1 = as modelled) and a one-sentence rationale.`,
    schema: placementSchema,
  });
  return freeSpot(g, mesh.size, normalizePlacement(r));
}

function normalizePlacement(r: Placement): Placement {
  const pos = (Array.isArray(r.position) ? r.position : [0, 0, 0]).map((v) => Number(v) || 0) as Vec3;
  return { position: pos, rotationY: Number(r.rotationY) || 0, scale: Math.min(5, Math.max(0.1, Number(r.scale) || 1)), rationale: String(r.rationale ?? '') };
}

/** [model_12 generate]~ scene_graph_2 + edit_action_plan → pose_update / pose_update_options. */
export async function poseUpdate(g: SceneGraph, plan: ActionPlan, sizes: Record<string, Vec3>, variant?: number): Promise<PoseUpdate> {
  const virtualIds = g.nodes.filter((n) => n.kind === 'virtual').map((n) => n.id);
  const r = await callModel<PoseUpdate>({
    role: 'model_12',
    system: ASSEMBLY_SYSTEM,
    prompt:
      `${sceneContext(g)}\n\nEdit plan: ${JSON.stringify({ summary: plan.summary, target_ids: plan.target_ids, placement_hint: plan.placement_hint })}\n` +
      `${variant !== undefined ? ARRANGEMENT_VARIANTS[variant] + '\n' : ''}Choose the target (one of: ${virtualIds.join(', ')}) and its complete new pose: position (bottom centre), rotationY, scale (absolute values, not deltas), and a one-sentence rationale.`,
    schema: { ...placementSchema, properties: { target_id: { type: 'string', enum: virtualIds.length ? virtualIds : ['none'] }, ...placementSchema.properties }, required: ['target_id', ...placementSchema.required], examples: [{ target_id: virtualIds[0] ?? 'none', position: [1, 0, 1], rotationY: 0.5, scale: 1.2, rationale: 'Turned toward the fountain.' }] },
  });
  const target = virtualIds.includes(r.target_id) ? r.target_id : plan.target_ids[0];
  if (!target) throw new Error('Assembly agent did not pick a valid object to update');
  const p = freeSpot(g, sizes[target] ?? [1, 1, 1], normalizePlacement(r), target);
  return { target_id: target, ...p };
}

/** [model_12 select] scene_graph_2 + removal_action_plan → removal_targets / removal_options. */
export async function selectRemoval(g: SceneGraph, plan: ActionPlan, variant?: number): Promise<RemovalSet> {
  const virtualIds = g.nodes.filter((n) => n.kind === 'virtual').map((n) => n.id);
  const r = await callModel<RemovalSet>({
    role: 'model_12',
    system: ASSEMBLY_SYSTEM + ' You may only remove virtual objects.',
    prompt:
      `${sceneContext(g)}\n\nRemoval plan: ${JSON.stringify({ summary: plan.summary, target_ids: plan.target_ids })}\n` +
      `${variant !== undefined ? ['Choose the most literal interpretation.', 'Choose a plausible alternative interpretation (e.g. a different subset).', 'Choose a broader or narrower interpretation than the others.'][variant] + '\n' : ''}` +
      `Select which virtual objects to remove (ids from: ${virtualIds.join(', ')}) and give a one-sentence rationale.`,
    schema: { type: 'object', properties: { target_ids: { type: 'array', items: { type: 'string' }, minItems: 1 }, rationale: { type: 'string' } }, required: ['target_ids', 'rationale'], examples: [{ target_ids: virtualIds.slice(0, 1), rationale: 'The requested object.' }] },
  });
  const ids = [...new Set((r.target_ids ?? []).filter((id) => virtualIds.includes(id)))];
  if (!ids.length) throw new Error('Assembly agent selected no removable objects');
  return { target_ids: ids, rationale: String(r.rationale ?? '') };
}

export { assetSize };
