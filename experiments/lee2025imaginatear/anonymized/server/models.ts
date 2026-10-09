// Every [model_n op] of the design: one prompt and one output schema per operation.
// Each function receives only the representations present in the step's preceding state.
import { z } from 'zod';
import { callModel } from './llm.js';
import { round } from './geom.js';
import type {
  Asset3D, CommandRecord, DenseDepth, EditOp, Enhancement, ObjectCrop, ObjectLabel, Placement,
  SceneGraph, SelectionRecord, UserPose, Vec3,
} from './types.js';
import { ACTIONS } from './types.js';

const num = z.number();
const vec3 = z.tuple([num, num, num]);
const hex = z.string().regex(/^#[0-9a-fA-F]{6}$/);

/** Compact text form of r10 for model context. */
export function graphToText(g: SceneGraph, pose?: UserPose): string {
  const r = g.room;
  const lines = [
    `Room bounds (meters, y up, floor at y=0): x ${round(r.min[0])}..${round(r.max[0])}, z ${round(r.min[2])}..${round(r.max[2])}, height ${round(r.max[1])}.`,
    'Objects (id | label | description | floor-center x,y,z | size w,h,d | yaw deg | color):',
    ...g.objects
      .filter((o) => !o.hidden)
      .map((o) => {
        const s = o.size.map((v) => round(v * o.scale)).join(',');
        return `- ${o.id} | ${o.label} | ${o.description} | ${o.position.map((v) => round(v)).join(',')} | ${s} | ${round(o.yawDeg, 0)} | ${o.color}`;
      }),
    'Relations:',
    ...g.edges.map((e) => `- ${e.from} ${e.relation} ${e.to}`),
  ];
  if (pose)
    lines.push(
      `User stands at x=${round(pose.position[0])}, z=${round(pose.position[2])}, facing yaw ${round(pose.yawDeg, 0)} deg (yaw 0 faces -z, yaw 90 faces -x).`,
    );
  return lines.join('\n');
}

// ---------- Process 1 ----------

/** P1 model_1 modify: chooses enhancement parameters for r1_1 → r1_2 (applied with sharp). */
export async function model1EnhanceImage(imagePath: string): Promise<Enhancement> {
  return callModel({
    role: 'P1 model_1 modify',
    system: 'You are a photo-enhancement model for indoor room scans. Your output is applied to the photo to make objects easier to recognise (even exposure, natural colour, crisp edges).',
    prompt: 'Inspect the photo and choose enhancement parameters. brightness 0.7-1.4 (1 = unchanged), saturation 0.7-1.4, contrast 0.8-1.3, gamma 1.0-2.2 (1 = unchanged, higher lifts shadows), sharpen true/false. Keep changes modest.',
    images: [imagePath],
    schema: z.object({
      brightness: num.min(0.5).max(1.6),
      saturation: num.min(0.5).max(1.6),
      contrast: num.min(0.6).max(1.5),
      gamma: num.min(1).max(3),
      sharpen: z.boolean(),
      rationale: z.string(),
    }),
  });
}

/** P1 model_2 extract: relative depth grid r4 from r1_2. */
export async function model2EstimateDepth(imageId: string, imagePath: string): Promise<DenseDepth> {
  const W = 16;
  const H = 12;
  const out = await callModel({
    role: 'P1 model_2 extract',
    system: 'You are a monocular depth-estimation model.',
    prompt: `Divide the photo into a grid of ${H} rows x ${W} columns (row 0 = top). For each cell give the relative distance from the camera of the surface visible at the cell centre, from 0 (nearest in this photo) to 1 (farthest in this photo). Return "rows": ${H} arrays of ${W} numbers each.`,
    images: [imagePath],
    schema: z.object({ rows: z.array(z.array(num.min(0).max(1)).length(W)).length(H) }),
  });
  return { imageId, gridW: W, gridH: H, values: out.rows.flat() };
}

/** P1 model_3 extract: object masks r6_1 (bounding regions) from r1_2. */
export async function model3DetectObjects(imagePath: string) {
  const out = await callModel({
    role: 'P1 model_3 extract',
    system: 'You are an open-vocabulary object segmentation model for indoor scenes.',
    prompt: 'Find every distinct piece of furniture or object in the photo (not walls, floor, ceiling, windows or rugs). For each give a short name and its bounding box as fractions of image width/height [x0, y0, x1, y1] with 0,0 = top-left, and a confidence 0-1. Boxes must be tight around the object.',
    images: [imagePath],
    schema: z.object({
      objects: z.array(z.object({ name: z.string(), bbox: z.tuple([num, num, num, num]), confidence: num.min(0).max(1) })),
    }),
  });
  return out.objects;
}

/** P1 model_4 assign: labels r9 for crops r7 (with context crops r8). */
export async function model4LabelObjects(crops: ObjectCrop[], context: ObjectCrop[]): Promise<ObjectLabel[]> {
  if (!crops.length) return [];
  const images: string[] = [];
  crops.forEach((c, i) => images.push(c.file, context[i].file));
  const out = await callModel({
    role: 'P1 model_4 assign',
    system: 'You are an object-labelling model for indoor scenes.',
    prompt: `The images come in pairs: for object k, image 2k-1 is a tight crop and image 2k is the surrounding context with the object outlined in red. There are ${crops.length} objects with ids: ${crops.map((c) => c.maskId).join(', ')}. For each object assign a common category label (1-2 lowercase words, e.g. "sofa", "floor lamp", "coffee table") and a short visual description (colour, material, style; max 12 words).`,
    images,
    schema: z.object({ labels: z.array(z.object({ maskId: z.string(), label: z.string().min(1), description: z.string() })) }),
  });
  const ids = new Set(crops.map((c) => c.maskId));
  return out.labels
    .filter((l) => ids.has(l.maskId))
    .map((l) => ({ ...l, label: l.label.toLowerCase().trim() }));
}

// ---------- Processes 4–6 (model_6) ----------

/** P4 model_6 generate~: answer r16 to the spoken question r15 about r10. */
export async function model6Answer(g: SceneGraph, question: string): Promise<string> {
  const out = await callModel({
    role: 'P4 model_6 generate',
    system: 'You answer questions about a room using only its 3D scene graph. Be concise (1-4 sentences). Refer to objects by name, and give distances in meters when useful.',
    prompt: `${graphToText(g)}\n\nQuestion: ${question}`,
    schema: z.object({ answer: z.string().min(1) }),
  });
  return out.answer;
}

/** P5 model_6 generate~: idea suggestions r17* for the request r15. */
export async function model6Ideas(g: SceneGraph, request: string): Promise<string[]> {
  const out = await callModel({
    role: 'P5 model_6 generate',
    system: 'You suggest concrete, distinct ideas for changing or using a room, grounded in its 3D scene graph. Each idea is one sentence that names specific objects.',
    prompt: `${graphToText(g)}\n\nRequest: ${request}\n\nGive 4 distinct ideas.`,
    schema: z.object({ ideas: z.array(z.string().min(3)).min(2).max(6) }),
  });
  return out.ideas;
}

// ---------- Processes 8–14 ----------

/** model_7 assign: command record r25/r40/r46/r52 from a transcript. User pose is included only where r12 is in the state (P8). */
export async function model7Interpret(g: SceneGraph, transcript: string, pose?: UserPose): Promise<CommandRecord> {
  const ids = new Set(g.objects.map((o) => o.id));
  const out = await callModel({
    role: 'model_7 assign',
    system: 'You turn a spoken command about a room into a structured command record.',
    prompt: `${graphToText(g, pose)}\n\nCommand: "${transcript}"\n\nAssign:
- intent: "add" (bring a NEW object into the room), "move" (relocate one existing object), "modify" (change size/colour/rotation/position of specific existing object(s) by an amount), or "act_on_set" (remove/duplicate/rotate/drop objects that match a description, e.g. "remove all chairs").
- objectDescription: the new or targeted object in words.
- targetObjectIds: ids of existing objects the command acts on ([] for add).
- referenceObjectIds: ids of anchor objects mentioned for placement ([] if none).
- relation: spatial relation to the anchor ("next to", "on", "in front of", ...) or "".
- change: for modify/act_on_set, what to do in words; otherwise "".`,
    schema: z.object({
      intent: z.enum(['add', 'move', 'modify', 'act_on_set']),
      objectDescription: z.string(),
      targetObjectIds: z.array(z.string()),
      referenceObjectIds: z.array(z.string()),
      relation: z.string(),
      change: z.string(),
    }),
  });
  return {
    ...out,
    transcript,
    targetObjectIds: out.targetObjectIds.filter((i) => ids.has(i)),
    referenceObjectIds: out.referenceObjectIds.filter((i) => ids.has(i)),
  };
}

/** P8/P9 model_8 expand~: object description r26 → detailed visual prompt r27. */
export async function model8Expand(description: string): Promise<string> {
  const out = await callModel({
    role: 'model_8 expand',
    system: 'You expand a short object description into a detailed prompt for an image generator that draws a single piece of furniture or decor.',
    prompt: `Object: "${description}"\n\nWrite one paragraph (40-80 words): shape, proportions, real-world dimensions in meters, materials, colours (with hex codes), and style. The object is shown alone, three-quarter front view, on a plain light background.`,
    schema: z.object({ prompt: z.string().min(20) }),
  });
  return out.prompt;
}

/** Strip anything executable from model SVG and require an <svg> root. */
export function sanitizeSvg(svg: string): string {
  let s = svg.trim();
  const start = s.indexOf('<svg');
  const end = s.lastIndexOf('</svg>');
  if (start < 0 || end < 0) throw new Error('not an SVG');
  s = s.slice(start, end + 6);
  s = s.replace(/<script[\s\S]*?<\/script>/gi, '').replace(/\son\w+="[^"]*"/gi, '').replace(/(href)="(?!#)[^"]*"/gi, '');
  if (!/viewBox=/.test(s)) s = s.replace('<svg', '<svg viewBox="0 0 512 512"');
  if (!/xmlns=/.test(s)) s = s.replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg"');
  return s;
}

/** P8/P9 model_9 generate~: image(s) r28 / r32* from prompt r27 (SVG, the CLI cannot output raster images). */
export async function model9GenerateImage(prompt: string, n: number): Promise<string[]> {
  const out = await callModel({
    role: 'model_9 generate',
    system: 'You are an image generator. You draw images as standalone SVG documents (viewBox 0 0 512 512, no external references, no text).',
    prompt: `${prompt}\n\nDraw ${n} ${n > 1 ? 'clearly different design variants' : 'image'} of this object. Use shading with gradients for a 3D look, a light background rectangle and a soft floor shadow.`,
    schema: z.object({ svgs: z.array(z.string().min(50)).min(n).max(n + 2) }),
    timeoutMs: 360_000,
  });
  return out.svgs.slice(0, n).map(sanitizeSvg);
}

/** P8/P9 model_10 extract: foreground object r29/r33 from generated image r28/r32. */
export async function model10Foreground(pngPath: string, svg: string): Promise<string> {
  const out = await callModel({
    role: 'model_10 extract',
    system: 'You are a foreground-extraction (background removal) model operating on SVG images.',
    prompt: `The image you looked at is a rendering of this SVG:\n${svg}\n\nReturn the same SVG with only the object itself: remove background rectangles, floors, shadows and decorations not part of the object. Keep the viewBox. The background must be transparent.`,
    images: [pngPath],
    schema: z.object({ svg: z.string().min(50) }),
  });
  return sanitizeSvg(out.svg);
}

const assetSchema = z.object({
  name: z.string(),
  dimensions: vec3,
  parts: z
    .array(
      z.object({
        shape: z.enum(['box', 'cylinder', 'sphere', 'cone']),
        size: vec3,
        offset: vec3,
        rotationDeg: vec3,
        color: hex,
      }),
    )
    .min(1)
    .max(40),
});

/** P8/P9 model_11 translate: foreground image r29/r33 → 3D asset r30/r34 (primitives). The command record r25 gives real-world context. */
export async function model11ImageTo3D(pngPath: string, record: CommandRecord): Promise<Omit<Asset3D, 'id'>> {
  const out = await callModel({
    role: 'model_11 translate',
    system: 'You are an image-to-3D model. You reconstruct the object in the image as a set of 3D primitives in meters.',
    prompt: `The object was requested as: "${record.objectDescription}".\nBuild it from primitives (box, cylinder, sphere, cone). Coordinate frame: origin at the centre of the object's footprint on the floor, y up, the object's front faces +z.\n- box size = [width, height, depth]; cylinder/cone size = [radius, height, radius]; sphere size = [radius, radius, radius].\n- offset = centre of the primitive.\n- rotationDeg = [x, y, z] Euler degrees.\n- color = hex sampled from the image.\nUse realistic real-world dimensions; "dimensions" is the overall [width, height, depth]. Use 3-25 parts.`,
    images: [pngPath],
    schema: assetSchema,
  });
  return out;
}

const placementSchema = z.object({
  position: z.tuple([num, num]),
  elevation: num.min(0),
  yawDeg: num,
  scale: num.min(0.2).max(5),
  anchorObjectId: z.string(),
  rationale: z.string(),
});

/** model_12 generate~: placement(s) r31 / r36* / r42* for an object of the given size in r10. */
export async function model12Place(g: SceneGraph, record: CommandRecord, objectName: string, dims: Vec3, n: number, excludeId?: string): Promise<Placement[]> {
  const out = await callModel({
    role: 'model_12 generate (placement)',
    system: 'You are a spatial-layout model. You place objects in a room so they follow the request, stay inside the room, rest on the floor or on top of a supporting object, and do not overlap other objects.',
    prompt: `${graphToText(g)}\n\nRequest: "${record.transcript}" (relation "${record.relation}", anchors: ${record.referenceObjectIds.join(', ') || 'none'}).\nObject to place: ${objectName}${excludeId ? ` (existing object ${excludeId}; ignore its current position)` : ''}, footprint ${round(dims[0])} x ${round(dims[2])} m, height ${round(dims[1])} m.\n\nGive ${n} ${n > 1 ? 'clearly different candidate placements' : 'placement'}: position = [x, z] of the footprint centre, elevation = y of the object's bottom (0 for the floor, or the top height of the supporting object), yawDeg = rotation about y (0 = front faces +z), scale (1 = as given), anchorObjectId (id or ""), and a one-sentence rationale.`,
    schema: z.object({ placements: z.array(placementSchema).min(1) }),
  });
  return out.placements.slice(0, n).map((p) => clampPlacement(g, p));
}

function clampPlacement(g: SceneGraph, p: Placement): Placement {
  const { min, max } = g.room;
  return {
    ...p,
    position: [Math.min(max[0], Math.max(min[0], p.position[0])), Math.min(max[2], Math.max(min[2], p.position[1]))],
    elevation: Math.min(max[1], p.elevation),
  };
}

const editSchema = z.object({
  objectId: z.string(),
  translate: vec3,
  rotateDeg: num,
  scaleFactor: num.min(0.1).max(5),
  color: z.string(),
  rationale: z.string(),
});

/** P11/P12 model_12 generate~: edit op(s) r47 / r48* for the command record r46. */
export async function model12Edit(g: SceneGraph, record: CommandRecord, n: number): Promise<EditOp[]> {
  const out = await callModel({
    role: 'model_12 generate (edit)',
    system: 'You are a scene-editing model. You turn a command into concrete numeric edits of one object in a room.',
    prompt: `${graphToText(g)}\n\nCommand: "${record.transcript}" (targets: ${record.targetObjectIds.join(', ') || 'unspecified'}; change: ${record.change}).\n\nGive ${n} ${n > 1 ? 'different interpretations as candidate edits' : 'edit'}: objectId (existing id), translate [dx, dy, dz] meters, rotateDeg (yaw delta), scaleFactor (1 = unchanged), color ("#rrggbb" or "" for unchanged), rationale (one sentence).`,
    schema: z.object({ edits: z.array(editSchema).min(1) }),
  });
  const ids = new Set(g.objects.map((o) => o.id));
  const edits = out.edits.filter((e) => ids.has(e.objectId)).slice(0, n);
  if (!edits.length) throw new Error('model_12 referenced no existing object');
  return edits.map((e) => ({ ...e, color: /^#[0-9a-fA-F]{6}$/.test(e.color) ? e.color : '' }));
}

/** P13/P14 model_12 select: objects r53* / r54* the command r52 applies to, with the action. */
export async function model12Select(g: SceneGraph, record: CommandRecord, mode: 'all' | 'candidates'): Promise<SelectionRecord[]> {
  const out = await callModel({
    role: 'model_12 select',
    system: 'You select objects in a room scene graph that a command refers to.',
    prompt: `${graphToText(g)}\n\nCommand: "${record.transcript}" (change: ${record.change}).\n\n${
      mode === 'all'
        ? 'Select every object the command applies to.'
        : 'The command refers to ONE object; list the plausible candidates (up to 4), best first.'
    } For each give objectId, action — one of ${ACTIONS.map((a) => `"${a}"`).join(', ')}, or "edit" with an edit {objectId, translate [dx,dy,dz], rotateDeg, scaleFactor, color "#rrggbb" or "", rationale} — and a one-sentence rationale.`,
    schema: z.object({
      selections: z.array(
        z.object({
          objectId: z.string(),
          action: z.enum([...ACTIONS, 'edit']),
          edit: editSchema.optional(),
          rationale: z.string(),
        }),
      ),
    }),
  });
  const ids = new Set(g.objects.map((o) => o.id));
  return out.selections
    .filter((s) => ids.has(s.objectId) && (s.action !== 'edit' || s.edit))
    .map((s) => (s.edit ? { ...s, edit: { ...s.edit, objectId: s.objectId, color: /^#[0-9a-fA-F]{6}$/.test(s.edit.color) ? s.edit.color : '' } } : s));
}
