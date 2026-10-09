// model_2 (language model, extract) and model_3 (indoor scene synthesis, generate) steps.
// One prompt per operation, built only from the representations in the preceding state.
import { z } from 'zod';
import { callModel } from './llm.ts';
import {
  CATEGORIES, STYLES, FurnitureSpecSchema, FurnitureAttrSchema, WireframeAttrSchema,
  ObjectRequestSchema, RoomRequestSchema, WireframeRequestSchema, TypeRequestSchema,
  type ObjectRequest, type RoomRequest, type WireframeRequest, type TypeRequest,
  type FurnitureSpec, type FurnitureAttr, type WireframeAttr, type FurnitureConstraint,
  type RoomSpec, type FurnitureItem, type Vec2,
} from '../shared/types.ts';
import { sanitizeSpec, sanitizeAttr, sanitizeWireframe, fitToConstraint } from './validate.ts';

const MODEL_2 = process.env.MODEL_2 ?? 'haiku';
const MODEL_3 = process.env.MODEL_3 ?? 'sonnet';

const COORDS = `Coordinates are metres. The floor is centred on the origin: x runs from -width/2 (west wall) to +width/2 (east wall), z from -depth/2 (north wall) to +depth/2 (south wall). position is the centre of the object's footprint. size.w is the object's width along its own left-right axis, size.d its depth front-to-back, size.h its height. rotation is degrees about the vertical axis: 0 = front faces +z (back against the north wall), 90 = faces +x (back against the west wall), 180 = faces -z (back against the south wall), 270 = faces -x (back against the east wall).`;

const CATS = `Allowed categories: ${CATEGORIES.join(', ')}. Allowed styles: ${STYLES.join(', ')}.`;

const roomText = (r: RoomSpec) => `Room: ${r.room_type}, ${r.width} m wide (x) by ${r.depth} m deep (z), ${r.height} m high.`;

const EXTRACT_SYSTEM = `You are model_2, a language model that parses transcribed spoken requests in a VR interior-design application into structured fields. Map words to the closest allowed category or style (e.g. "couch" -> sofa, "TV bench" -> tv_stand, "shelf" -> bookshelf, "table" in a living room -> coffee_table). Use null for anything the speaker did not say. ${CATS}`;

// ---------- model_2 extract ----------

/** process 1: object_command -> object_request */
export function extractObjectRequest(object_command: string): Promise<ObjectRequest> {
  return callModel({
    role: 'model_2 extract object_request', model: MODEL_2, system: EXTRACT_SYSTEM, schema: ObjectRequestSchema,
    prompt: `The user is pointing at a spot in the room and said: "${object_command}"\nExtract the requested piece of furniture. color is a plain colour word or null.`,
  });
}

/** process 3: room_command -> room_request */
export function extractRoomRequest(room_command: string): Promise<RoomRequest> {
  return callModel({
    role: 'model_2 extract room_request', model: MODEL_2, system: EXTRACT_SYSTEM, schema: RoomRequestSchema,
    prompt: `The user asked for a complete room design: "${room_command}"\nExtract room_type (e.g. bedroom, living room, office, dining room), style, palette (colour words or null), must_include (categories explicitly mentioned) and object_count (only if a number was said).`,
  });
}

/** process 4: wireframe_command -> wireframe_request */
export function extractWireframeRequest(wireframe_command: string): Promise<WireframeRequest> {
  return callModel({
    role: 'model_2 extract wireframe_request', model: MODEL_2, system: EXTRACT_SYSTEM, schema: WireframeRequestSchema,
    prompt: `The user asked for a low-fidelity furniture layout: "${wireframe_command}"\nExtract room_type, must_include (categories explicitly mentioned) and object_count (only if a number was said).`,
  });
}

/** process 5: type_text -> type_request */
export function extractTypeRequest(type_text: string): Promise<TypeRequest> {
  return callModel({
    role: 'model_2 extract type_request', model: MODEL_2, system: EXTRACT_SYSTEM, schema: TypeRequestSchema,
    prompt: `While drawing an area on the floor the user said its furniture type: "${type_text}"\nReturn the single best-matching category.`,
  });
}

// ---------- model_3 generate ----------

const SCENE_SYSTEM = `You are model_3, an indoor scene synthesis model. You place furniture realistically: large pieces against walls, clear walkways of at least 0.7 m, no overlapping footprints except rugs (which lie under other furniture), seating facing tables or the TV, nightstands beside beds. Sizes must be realistic for each category. Colours are hex strings like #a0522d. ${CATS}\n${COORDS}`;

const describeItems = (items: Pick<FurnitureItem, 'category' | 'position' | 'size' | 'rotation'>[]) =>
  items.length
    ? items.map((f) => `- ${f.category} at (${f.position.x.toFixed(2)}, ${f.position.z.toFixed(2)}), ${f.size.w.toFixed(2)}x${f.size.d.toFixed(2)} m, rotation ${f.rotation}`).join('\n')
    : '(empty)';

const CandidatesSchema = z.object({ candidates: z.array(FurnitureSpecSchema).min(1) });

/** process 1: manual_layout + object_request + location -> object_candidates (three items) */
export async function generateObjectCandidates(
  manual_layout: { room: RoomSpec; furniture: FurnitureItem[] }, object_request: ObjectRequest, location: Vec2,
): Promise<FurnitureSpec[]> {
  const out = await callModel({
    role: 'model_3 generate object_candidates', model: MODEL_3, system: SCENE_SYSTEM, schema: CandidatesSchema,
    prompt: `${roomText(manual_layout.room)}\nFurniture already in the room:\n${describeItems(manual_layout.furniture)}\n\nThe user points at (${location.x.toFixed(2)}, ${location.z.toFixed(2)}) and requests:\n${JSON.stringify(object_request)}\n\nSuggest exactly 3 distinct candidate items of category "${object_request.category}" that satisfy the request and fit at that spot without colliding with existing furniture. Vary them (style, colour, size) where the request leaves freedom; honour every attribute the user stated. Give each a short descriptive name.`,
  });
  const specs = out.candidates.slice(0, 3).map((c) => sanitizeSpec({ ...c, category: object_request.category }));
  while (specs.length < 3) specs.push({ ...specs[specs.length - 1], name: `${specs[specs.length - 1].name} (variant)` });
  return specs;
}

const FurnitureListSchema = z.object({ furniture: z.array(FurnitureAttrSchema).min(1).max(20) });

/** process 3: room + room_request -> furniture_attributes */
export async function generateRoomFurniture(room: RoomSpec, room_request: RoomRequest): Promise<FurnitureAttr[]> {
  const out = await callModel({
    role: 'model_3 generate furniture_attributes (room)', model: MODEL_3, system: SCENE_SYSTEM, schema: FurnitureListSchema,
    prompt: `${roomText(room)}\nRoom request:\n${JSON.stringify(room_request)}\n\nGenerate a complete, fully furnished layout for this room as a list of furniture with category, name, style, color, size, position and rotation. Include every category in must_include. ${room_request.object_count ? `Use about ${room_request.object_count} objects.` : 'Use 6 to 12 objects.'}`,
  });
  return out.furniture.map((f) => sanitizeAttr(f, room));
}

const WireframeListSchema = z.object({ wireframes: z.array(WireframeAttrSchema).min(1).max(20) });

/** process 4: room + wireframe_request -> wireframe_attributes */
export async function generateWireframeLayout(room: RoomSpec, wireframe_request: WireframeRequest): Promise<WireframeAttr[]> {
  const out = await callModel({
    role: 'model_3 generate wireframe_attributes', model: MODEL_3, system: SCENE_SYSTEM, schema: WireframeListSchema,
    prompt: `${roomText(room)}\nLayout request:\n${JSON.stringify(wireframe_request)}\n\nPropose furniture placements as floor rectangles: type (category), centre x and z, footprint w (along the object's width) and d (depth), rotation. Include every category in must_include. ${wireframe_request.object_count ? `Use about ${wireframe_request.object_count} rectangles.` : 'Use 5 to 10 rectangles.'}`,
  });
  return out.wireframes.map((w) => sanitizeWireframe(w, room));
}

/** process 6: furniture_constraints -> furniture_attributes (furniture matching the wireframes) */
export async function generateFromConstraints(room: RoomSpec, furniture_constraints: FurnitureConstraint[]): Promise<FurnitureAttr[]> {
  const list = furniture_constraints.map((c, i) => `${i}. ${c.type} centre (${c.x.toFixed(2)}, ${c.z.toFixed(2)}), footprint ${c.w.toFixed(2)} x ${c.d.toFixed(2)} m, rotation ${c.rotation}`).join('\n');
  const out = await callModel({
    role: 'model_3 generate furniture_attributes (constraints)', model: MODEL_3, system: SCENE_SYSTEM, schema: FurnitureListSchema,
    prompt: `${roomText(room)}\nFurniture constraints (one per wireframe rectangle):\n${list}\n\nFor each constraint, in the same order, generate one furniture item of exactly that category that fits inside the rectangle: same position, width and depth no larger than the footprint, rotation equal to the rectangle's rotation or rotated by 180 so the front faces into the room. Choose a coherent style and colour scheme across all items and a realistic height. Return exactly ${furniture_constraints.length} items.`,
  });
  return furniture_constraints.map((c, i) => fitToConstraint(out.furniture[i], c, room));
}
