// One prompt per model operation in design.json. Each is built only from the representations
// in the state that precedes the operation.
import { callModel } from './model.js';
import {
  CATEGORIES, ZONE_TYPES,
  objectRequestSchema, roomRequestSchema, wireframeRequestSchema, typeRequestSchema,
  candidatesSchema, furnitureAttributesSchema, wireframeAttributesSchema,
  validateObjectRequest, validateRoomRequest, validateWireframeRequest, validateTypeRequest,
  validateFurnitureSpec, validateFurnitureAttributes, validateZoneSpec,
  type FurnitureAttributes, type FurnitureConstraint, type FurnitureSpec, type ObjectRequest,
  type RoomRequest, type TypeRequest, type WireframeRequest, type ZoneSpec,
} from '../shared/schemas.js';

type Room = { width: number; depth: number; name?: string };
type Placed = FurnitureAttributes & { id?: string };

const EXTRACT_SYSTEM =
  'You convert a spoken interior-design command (already transcribed, may contain recognition errors) into a structured request. ' +
  'Only use the allowed enum values. Do not invent requirements the user did not state; use null or empty values instead.';

const GENERATE_SYSTEM =
  'You are an interior designer working on a top-down floor plan. Units are centimetres; x grows to the right from the left wall, ' +
  'y grows downward from the top wall. Use realistic furniture dimensions, keep walkways of at least 60 cm, avoid overlaps, ' +
  'and place wall-hugging furniture (beds, wardrobes, shelves, tv stands, sofas) against walls. Colors are hex #rrggbb.';

const describeItems = (items: Placed[]) =>
  items.length
    ? items.map((i) => `- ${i.name} (${i.category}) ${i.width}x${i.depth} at (${i.x},${i.y}) rot ${i.rotation}`).join('\n')
    : '(empty)';

// ---------------- P1: manual layout ----------------

/** P1 model_2 extract: object_command → object_request */
export async function extractObjectRequest(objectCommand: string): Promise<ObjectRequest> {
  const raw = await callModel({
    role: 'model_2 extract object_request',
    system: EXTRACT_SYSTEM,
    prompt: `The user pointed at a spot on the floor plan and said:\n"${objectCommand}"\n\n` +
      `Extract the single piece of furniture they want placed there. category must be one of: ${CATEGORIES.join(', ')} ` +
      '(choose the closest). color/style/material: words the user used, or null. size: small/medium/large or null.',
    schema: objectRequestSchema,
  });
  const v = validateObjectRequest(raw);
  if (!v) throw new Error('The request did not name a supported furniture type.');
  return v;
}

/** P1 model_3 generate~: manual_layout + object_request + location → object_candidates* */
export async function generateObjectCandidates(
  room: Room, layout: Placed[], request: ObjectRequest, location: { x: number; y: number },
): Promise<FurnitureSpec[]> {
  const raw = await callModel<{ candidates: unknown[] }>({
    role: 'model_3 generate object_candidates',
    system: GENERATE_SYSTEM,
    prompt: `Room: ${room.width} x ${room.depth} cm.\nCurrent layout:\n${describeItems(layout)}\n\n` +
      `The user wants to place furniture at (${Math.round(location.x)}, ${Math.round(location.y)}).\n` +
      `Request: ${JSON.stringify(request)}\n\n` +
      'Propose 4 distinct candidate pieces that satisfy the request (all of category "' + request.category + '"), ' +
      'varying in style, color, shape or size where the user left it open, and sized to fit the free space around that spot.',
    schema: candidatesSchema,
  });
  const list = (raw?.candidates ?? []).map(validateFurnitureSpec).filter((c): c is FurnitureSpec => !!c)
    .filter((c) => c.category === request.category); // enforce: candidates match the requested object
  if (!list.length) throw new Error('The model returned no valid candidates.');
  return list.slice(0, 6);
}

// ---------------- P3: automatic layout ----------------

/** P3 model_2 extract: room_command → room_request */
export async function extractRoomRequest(roomCommand: string): Promise<RoomRequest> {
  const raw = await callModel({
    role: 'model_2 extract room_request',
    system: EXTRACT_SYSTEM,
    prompt: `The user described the room they want furnished:\n"${roomCommand}"\n\n` +
      `Extract purpose (e.g. "bedroom", "home office"), occupants, style, and furniture categories they require (mustHave) ` +
      `or reject (avoid). Categories: ${CATEGORIES.join(', ')}.`,
    schema: roomRequestSchema,
  });
  const v = validateRoomRequest(raw);
  if (!v) throw new Error('Could not understand the room request.');
  return v;
}

/** P3 model_3 generate~: room + room_request → furniture_attributes* */
export async function generateRoomLayout(room: Room, request: RoomRequest): Promise<FurnitureAttributes[]> {
  const raw = await callModel<{ furniture: unknown[] }>({
    role: 'model_3 generate furniture_attributes (room)',
    system: GENERATE_SYSTEM,
    prompt: `Room: ${room.width} x ${room.depth} cm.\nRequest: ${JSON.stringify(request)}\n\n` +
      'Furnish the whole room. Return every piece with its center position and rotation (0 = front faces down/+y, 90 = faces left, 180 = faces up, 270 = faces right). ' +
      'Include every mustHave category and none of the avoid categories.',
    schema: furnitureAttributesSchema,
  });
  const items = (raw?.furniture ?? []).map((f) => validateFurnitureAttributes(f, room))
    .filter((f): f is FurnitureAttributes => !!f)
    .filter((f) => !request.avoid.includes(f.category));
  if (!items.length) throw new Error('The model returned no valid furniture.');
  return items;
}

// ---------------- P4: generated wireframes ----------------

/** P4 model_2 extract: wireframe_command → wireframe_request */
export async function extractWireframeRequest(command: string): Promise<WireframeRequest> {
  const raw = await callModel({
    role: 'model_2 extract wireframe_request',
    system: EXTRACT_SYSTEM,
    prompt: `The user described how the room should be divided into functional zones:\n"${command}"\n\n` +
      `List the zones they want. Zone types: ${ZONE_TYPES.join(', ')}. If the user only names the room's purpose, infer the typical zones for it.`,
    schema: wireframeRequestSchema,
  });
  const v = validateWireframeRequest(raw);
  if (!v || !v.zones.length) throw new Error('No zones recognised in the request.');
  return v;
}

/** P4 model_3 generate~: room + wireframe_request → wireframe_attributes* */
export async function generateWireframes(room: Room, request: WireframeRequest): Promise<ZoneSpec[]> {
  const raw = await callModel<{ zones: unknown[] }>({
    role: 'model_3 generate wireframe_attributes',
    system: GENERATE_SYSTEM,
    prompt: `Room: ${room.width} x ${room.depth} cm.\nRequested zones: ${JSON.stringify(request)}\n\n` +
      'Partition the floor into non-overlapping rectangular zones, one per requested zone, given by top-left corner and size. ' +
      'Leave circulation space between zones. Zones must lie fully inside the room.',
    schema: wireframeAttributesSchema,
  });
  const zones = (raw?.zones ?? []).map((z) => validateZoneSpec(z, room)).filter((z): z is ZoneSpec => !!z);
  if (!zones.length) throw new Error('The model returned no valid zones.');
  return zones;
}

// ---------------- P5: drawn wireframe type ----------------

/** P5 model_2 extract: type_text → type_request */
export async function extractTypeRequest(typeText: string): Promise<TypeRequest> {
  const raw = await callModel({
    role: 'model_2 extract type_request',
    system: EXTRACT_SYSTEM,
    prompt: `The user drew a rectangle on the floor plan and said what it is for:\n"${typeText}"\n\n` +
      `Pick the zone type (one of ${ZONE_TYPES.join(', ')}) and a short label in the user's words.`,
    schema: typeRequestSchema,
  });
  const v = validateTypeRequest(raw);
  if (!v) throw new Error('Could not recognise a zone type.');
  return v;
}

// ---------------- P6: scaffolded layout ----------------

/** P6 model_3 generate~: furniture_constraints* → furniture_attributes* */
export async function generateZoneFurniture(constraints: FurnitureConstraint[]): Promise<FurnitureAttributes[]> {
  if (!constraints.length) return [];
  const room = constraints[0].room;
  const schema = structuredClone(furnitureAttributesSchema) as any;
  schema.properties.furniture.items.properties.zoneId = { type: 'string' };
  schema.properties.furniture.items.required.push('zoneId');
  const raw = await callModel<{ furniture: any[] }>({
    role: 'model_3 generate furniture_attributes (zones)',
    system: GENERATE_SYSTEM,
    prompt: `Room: ${room.width} x ${room.depth} cm.\nFurnish each zone below. Every piece must lie fully inside its zone's bounds ` +
      '(bounds are top-left x,y plus width/depth). Density: minimal = only essentials, standard = typical, full = richly furnished.\n\n' +
      constraints.map((c) => JSON.stringify({ zoneId: c.zoneId, zoneType: c.zoneType, bounds: c.bounds, density: c.density })).join('\n'),
    schema,
  });
  const byId = new Map(constraints.map((c) => [c.zoneId, c]));
  const out: FurnitureAttributes[] = [];
  for (const f of raw?.furniture ?? []) {
    const c = byId.get(f?.zoneId);
    if (!c) continue;
    // enforce: each piece stays inside its zone
    const local = validateFurnitureAttributes(
      { ...f, x: f.x - c.bounds.x, y: f.y - c.bounds.y },
      { width: c.bounds.width, depth: c.bounds.depth },
    );
    if (local) out.push({ ...local, x: local.x + c.bounds.x, y: local.y + c.bounds.y });
  }
  if (!out.length) throw new Error('The model returned no valid furniture for the zones.');
  return out;
}
