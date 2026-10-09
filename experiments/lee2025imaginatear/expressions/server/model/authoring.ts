// Model steps of processes 4–14. One prompt per operation; each prompt is built only from the
// representations present in the state preceding the step (see design.json).
import { z } from "zod";
import type { ActionPlan, BrainstormIdea, Mesh, Placement, Pose, PoseUpdate, RemovalTarget, SceneGraph } from "../../shared/types.ts";
import { ActionPlanSchema, MeshSchema, PlacementSchema, PoseUpdateSchema } from "../../shared/types.ts";
import { callModel } from "./provider.ts";
import { normaliseMesh } from "../assets/meshUtil.ts";
import { clampPosition } from "../scene/tool9.ts";

const COORDS =
  "Coordinates are metres in a right-handed frame: y is up, the ground is at y = groundY, x and z are horizontal. " +
  "yawDeg is rotation about +y (0 = object front faces +z, 90 = faces +x).";

export function describeSceneGraph(g: SceneGraph): string {
  return JSON.stringify({
    groundY: g.groundY,
    bounds: g.bounds,
    nodes: g.nodes.filter((n) => !n.hidden).map((n) => ({
      id: n.id, kind: n.kind, label: n.label,
      center: n.centroid, size: n.max.map((v, i) => +(v - n.min[i]).toFixed(2)), top: n.max[1],
      ...(n.kind === "virtual" ? { position: n.position, yawDeg: n.yawDeg, scale: n.scale } : {}),
    })),
    edges: g.edges.map((e) => `${e.from} ${e.relation} ${e.to}`),
  });
}

export function describePose(p: Pose): string {
  const y = (p.yawDeg * Math.PI) / 180;
  // user camera looks along -z rotated by yaw
  const f = [-Math.sin(y), 0, -Math.cos(y)].map((v) => +v.toFixed(2));
  return `The user stands at x=${p.position[0].toFixed(2)}, z=${p.position[2].toFixed(2)} (eye height y=${p.position[1].toFixed(2)}), looking along the horizontal direction [${f.join(", ")}]; "right of the user" is [${(-f[2]).toFixed(2)}, 0, ${f[0].toFixed(2)}].`;
}

const AUTHOR_SYSTEM = "You are a component of an in-situ AR authoring tool that places virtual 3D content into a scanned real place. Answer only via the required JSON structure.";

// ---------- model_6 generate~ (processes 4 & 5) ----------
export async function model6Generate(g: SceneGraph, request: string, mode: "idea" | "suggestions"): Promise<BrainstormIdea | string[]> {
  const base =
    `Scanned place (scene graph of the real objects and any virtual content already placed): ${describeSceneGraph(g)}\n` +
    `The user is brainstorming what AR content to create here and said: "${request}".\n`;
  if (mode === "idea") {
    return callModel({
      role: "model_6 generate (idea)", system: AUTHOR_SYSTEM,
      prompt: base + "Propose ONE concrete, creative AR content idea that fits this specific place and its objects. Give a short title and a 1-3 sentence description that names which real objects it uses.",
      schema: z.object({ title: z.string().min(1).max(80), description: z.string().min(1).max(500) }),
    });
  }
  const out = await callModel({
    role: "model_6 generate (suggestions)", system: AUTHOR_SYSTEM,
    prompt: base + "Give 4 short, diverse, concrete suggestions (one sentence each) for AR content that fits this place and refers to its real objects.",
    schema: z.object({ suggestions: z.array(z.string().min(1).max(240)).min(2).max(6) }),
  });
  return out.suggestions;
}

// ---------- model_7 assign: request (+ scene graph, + user pose in process 8) → action plan ----------
export async function model7Assign(g: SceneGraph, request: string, userPose: Pose | null): Promise<ActionPlan> {
  return callModel({
    role: "model_7 assign", system: AUTHOR_SYSTEM,
    prompt:
      `${COORDS}\nScene graph: ${describeSceneGraph(g)}\n` +
      (userPose ? describePose(userPose) + "\n" : "") +
      `User command: "${request}"\n` +
      `Classify the command into an action plan:\n` +
      `- intent "create_new": make a new 3D asset that does not exist yet; assetDescription = what to create (object only, no placement words).\n` +
      `- intent "use_existing": reuse an asset from the library (the user says e.g. "another", "the same", "a bench from the library", or asks for a common prop); assetDescription = what to fetch.\n` +
      `- intent "edit": move/rotate/scale an already placed virtual object; targetDescription = which virtual object (use its id if clear), editDescription = the change.\n` +
      `- intent "remove": delete placed virtual object(s); targetDescription = which.\n` +
      `- "unknown" if none applies.\n` +
      `placementHint: where the user wants it, resolved against named scene-graph node ids` +
      (userPose ? " and, if the user refers to themself (\"in front of me\"), concrete x/z coordinates computed from their pose" : "") +
      `. summary: one sentence restating the plan.`,
    schema: ActionPlanSchema,
  });
}

// ---------- model_8 expand~: asset_prompt → boosted_prompt ----------
export async function model8Expand(assetPrompt: string): Promise<string> {
  const out = await callModel({
    role: "model_8 expand", system: AUTHOR_SYSTEM,
    prompt:
      `Expand this short asset request into a detailed visual prompt for generating a single 3D-printable-looking object: "${assetPrompt}". ` +
      `Describe shape, main parts, proportions, colours, materials and approximate real-world size in metres. One object only, no scene, no background. 2-4 sentences.`,
    schema: z.object({ boostedPrompt: z.string().min(10).max(1200) }),
  });
  return out.boostedPrompt;
}

// ---------- model_9 generate~: boosted_prompt → reference_image (SVG) ----------
export function sanitiseSvg(svg: string): string {
  let s = svg.trim();
  const start = s.indexOf("<svg");
  const end = s.lastIndexOf("</svg>");
  if (start < 0 || end < 0) throw new Error("not an SVG");
  s = s.slice(start, end + 6);
  s = s.replace(/<script[\s\S]*?<\/script>/gi, "").replace(/<foreignObject[\s\S]*?<\/foreignObject>/gi, "")
    .replace(/\son\w+\s*=\s*("[^"]*"|'[^']*')/gi, "").replace(/(href\s*=\s*["'])(?!#)[^"']*["']/gi, '$1#"');
  if (!/xmlns=/.test(s)) s = s.replace("<svg", '<svg xmlns="http://www.w3.org/2000/svg"');
  return s;
}
const SvgSchema = z.object({ svg: z.string().min(40).max(30000) });

export async function model9Generate(boostedPrompt: string, variant?: { index: number; of: number }): Promise<string> {
  const out = await callModel({
    role: "model_9 generate", system: AUTHOR_SYSTEM,
    prompt:
      `Create a concept illustration as a self-contained SVG (viewBox 0 0 512 512) of: ${boostedPrompt}\n` +
      `Show the object from a 3/4 front view, centred, filling about 60% of the canvas, standing on a simple ground with a simple background (sky/backdrop shapes). ` +
      `Use flat fills and simple shading; no text, no external references, no gradients or filters. Keep it compact: at most 40 shape elements and under 6000 characters in total.` +
      (variant ? ` This is design variant ${variant.index + 1} of ${variant.of}: make it clearly different in form or style from the other variants.` : ""),
    schema: SvgSchema,
    timeoutMs: 240_000,
  });
  return sanitiseSvg(out.svg);
}

// ---------- model_10 extract: reference_image → foreground_image ----------
export async function model10Extract(referenceSvg: string): Promise<string> {
  const out = await callModel({
    role: "model_10 extract", system: AUTHOR_SYSTEM,
    prompt:
      `Foreground extraction. Below is an SVG image. Return a new SVG with the same viewBox that keeps ONLY the main foreground object ` +
      `(remove sky, backdrop, ground plane, shadows on the ground and decorative background shapes) on a transparent background. Keep it compact (no new detail).\n\n${referenceSvg}`,
    schema: SvgSchema,
    timeoutMs: 240_000,
  });
  return sanitiseSvg(out.svg);
}

// ---------- model_11 translate: foreground_image → generated_mesh ----------
export async function model11Translate(foregroundSvg: string, plan: ActionPlan, id: string): Promise<Mesh> {
  const out = await callModel({
    role: "model_11 translate", system: AUTHOR_SYSTEM,
    prompt:
      `Image-to-3D. Reconstruct the object in this SVG image as a 3D model composed of primitives. ` +
      `The object is "${plan.assetDescription || plan.summary}". Use metres at realistic real-world scale, y up, base at y=0, centred at x=z=0, front facing +z. ` +
      `Primitive sizes: box [width,height,depth]; sphere [radius]; cylinder [radiusTop,radiusBottom,height]; cone [radius,height]; torus [radius,tubeRadius] (lies in the x-y plane); capsule [radius,length]. ` +
      `position = centre of the primitive; rotation = Euler degrees [x,y,z]; colour as #rrggbb taken from the image. Use 4-30 primitives that capture the silhouette and colours.\n\n${foregroundSvg}`,
    schema: MeshSchema,
    timeoutMs: 300_000,
  });
  return normaliseMesh(out, { id, source: "generated", description: plan.assetDescription, imageSvg: foregroundSvg });
}

// ---------- model_12 generate~: placement_plan / placement_options ----------
function validatePlacement(g: SceneGraph, p: Placement): Placement {
  const anchor = g.nodes.find((n) => n.id === p.anchorNodeId);
  let y = p.position[1];
  if (anchor && /\bon\b|on_top|top/.test(p.relation)) y = anchor.max[1];
  else if (Math.abs(y - g.groundY) < 0.3) y = g.groundY;
  return { ...p, position: clampPosition(g, [p.position[0], y, p.position[2]]), anchorNodeId: anchor ? anchor.id : "" };
}

export async function model12Place(g: SceneGraph, mesh: Mesh, plan: ActionPlan, count: number): Promise<Placement[]> {
  const size = mesh.max.map((v, i) => +(v - mesh.min[i]).toFixed(2));
  const out = await callModel({
    role: "model_12 generate (placement)", system: AUTHOR_SYSTEM,
    prompt:
      `${COORDS}\nScene graph: ${describeSceneGraph(g)}\n` +
      `Asset to place: "${mesh.name}", size at scale 1 [w,h,d] = [${size.join(", ")}] m, its origin is the centre of its base.\n` +
      `Action plan: ${JSON.stringify(plan)}\n` +
      `Propose ${count} placement${count > 1 ? " options that are meaningfully different from each other" : ""}. ` +
      `position = where the base centre goes: y = groundY when on the ground, or the "top" of the supporting node when placed on an object (then relation "on" and anchorNodeId = that node). ` +
      `Avoid intersecting other objects, respect the hint, keep it within bounds. scale 1 unless resizing is implied. rationale: one short sentence.`,
    schema: z.object({ placements: z.array(PlacementSchema).min(1).max(5) }),
  });
  return out.placements.slice(0, count).map((p) => validatePlacement(g, p));
}

// ---------- model_12 generate~: pose_update / pose_update_options ----------
export async function model12PoseUpdate(g: SceneGraph, plan: ActionPlan, count: number): Promise<PoseUpdate[]> {
  const virtualIds = g.nodes.filter((n) => n.kind === "virtual" && !n.hidden).map((n) => n.id);
  if (!virtualIds.length) throw new Error("There are no placed virtual objects to edit.");
  const out = await callModel({
    role: "model_12 generate (pose update)", system: AUTHOR_SYSTEM,
    prompt:
      `${COORDS}\nScene graph: ${describeSceneGraph(g)}\nEdit plan: ${JSON.stringify(plan)}\n` +
      `Produce ${count} new pose${count > 1 ? " options (different interpretations or magnitudes)" : ""} for the virtual object to edit. ` +
      `objectId must be one of: ${virtualIds.join(", ")}. Give the full resulting position (base centre), yawDeg and scale. rationale: one short sentence.`,
    schema: z.object({ updates: z.array(PoseUpdateSchema).min(1).max(5) }),
  });
  const valid = out.updates.filter((u) => virtualIds.includes(u.objectId)).slice(0, count);
  if (!valid.length) throw new Error("model_12 did not reference a placed virtual object");
  return valid.map((u) => ({ ...u, ...validatePlacement(g, u), objectId: u.objectId }));
}

// ---------- model_12 select: removal_targets / removal_options ----------
export async function model12Select(g: SceneGraph, plan: ActionPlan, mode: "targets" | "options"): Promise<RemovalTarget[]> {
  const virtualIds = g.nodes.filter((n) => n.kind === "virtual" && !n.hidden).map((n) => n.id);
  if (!virtualIds.length) throw new Error("There are no placed virtual objects to remove.");
  const out = await callModel({
    role: `model_12 select (${mode})`, system: AUTHOR_SYSTEM,
    prompt:
      `${COORDS}\nScene graph: ${describeSceneGraph(g)}\nRemoval plan: ${JSON.stringify(plan)}\n` +
      (mode === "targets"
        ? `Select exactly the virtual objects the user wants removed.`
        : `List the 1-4 most likely candidate virtual objects the user may mean, most likely first.`) +
      ` Only ids from: ${virtualIds.join(", ")}. reason: short phrase.`,
    schema: z.object({ targets: z.array(z.object({ nodeId: z.string(), reason: z.string().max(200) })).max(10) }),
  });
  return out.targets.filter((t) => virtualIds.includes(t.nodeId));
}
