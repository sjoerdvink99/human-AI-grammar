// The design's processes, step by step. Each step is logged with its actor and operation.
import { uid, type FurnitureSpec, type ObjectRequest, type RoomRequest, type Vec2, type WireframeRequest, type FurnitureConstraint, type Wireframe, type WireframeAttr } from '../../shared/types.ts';
import { normalizeStroke, orientationAt, clampToRoom } from '../../shared/geometry.ts';
import { api } from './api.ts';
import { speak } from './speech.ts';
import { renderThumbnail } from './furniture.ts';
import { store } from './state.ts';
import { log } from './log.ts';

async function step<T>(actor: string, label: string, fn: () => Promise<T> | T, show?: (v: T) => string): Promise<T> {
  const entry = log(actor, label);
  try {
    const v = await fn();
    entry.done(show ? show(v) : undefined);
    return v;
  } catch (e) {
    entry.fail((e as Error).message);
    throw e;
  }
}
const json = (v: unknown) => JSON.stringify(v);

// ---------------- process 7: spoken confirmation ----------------

/** tool translate: object_request -> confirmation_text */
export function confirmationText(r: ObjectRequest): string {
  const words = [r.size_hint, r.color, r.style, r.material, r.category.replace('_', ' ')].filter(Boolean).join(' ');
  return `Looking for a ${words}. Here are three options.`;
}

/** process 7: object_request -> confirmation_text -> confirmation_audio */
export function playConfirmation(object_request: ObjectRequest) {
  const text = log('tool', 'translate → confirmation_text');
  const confirmation_text = confirmationText(object_request);
  text.done(confirmation_text);
  const audio = log('model_4', 'translate → confirmation_audio');
  speak(confirmation_text);
  audio.done('spoken');
}

// ---------------- process 1: manual creation with voice and pointing ----------------

export interface FurnitureOption { spec: FurnitureSpec; thumbnail: string }

/** model_2 extract: object_command -> object_request (then process 7). */
export async function interpretObjectCommand(object_command: string): Promise<ObjectRequest> {
  const object_request = await step('model_2', 'extract → object_request', () => api.objectRequest(object_command), json);
  playConfirmation(object_request);
  return object_request;
}

/** model_3 generate~ then tool translate: -> object_candidates -> furniture_options */
export async function suggestFurniture(object_request: ObjectRequest, location: Vec2): Promise<FurnitureOption[]> {
  const ws = store.active;
  const object_candidates = await step('model_3', 'generate~ → object_candidates (3)', () =>
    api.objectCandidates({ room: ws.room, furniture: ws.furniture }, object_request, location), (c) => c.map((s) => s.name).join(' · '));
  return step('tool', 'translate → furniture_options', () => object_candidates.map((spec) => ({ spec, thumbnail: renderThumbnail(spec) })), () => 'rendered 3 previews');
}

/** tool compose / human compose: furniture_choice (or catalog_choice) + location -> manual_layout */
export function placeFurniture(choice: FurnitureSpec, location: Vec2, rotation?: number, actor = 'tool') {
  const ws = store.active;
  const rot = rotation ?? orientationAt(location, ws.room);
  const position = clampToRoom(location, choice.size.w, choice.size.d, rot, ws.room);
  store.update((w) => {
    w.view = 'furnished';
    w.furniture.push({ ...structuredClone(choice), id: uid(), position, rotation: rot });
  });
  log(actor, 'compose → manual_layout').done(`placed ${choice.name}`);
}

// ---------------- process 3: automatic creation of a full-room layout ----------------

export async function interpretRoomCommand(room_command: string): Promise<RoomRequest> {
  return step('model_2', 'extract → room_request', () => api.roomRequest(room_command), json);
}

/** model_3 generate~ -> furniture_attributes; tool translate -> automatic_layout */
export async function generateRoom(room_request: RoomRequest) {
  const ws = store.active;
  const furniture_attributes = await step('model_3', 'generate~ → furniture_attributes', () => api.roomFurniture(ws.room, room_request), (a) => `${a.length} objects`);
  await step('tool', 'translate → automatic_layout', () => {
    store.update((w) => {
      w.room.room_type = room_request.room_type;
      w.view = 'furnished';
      w.furniture = furniture_attributes.map((a) => ({ ...a, id: uid() }));
    }, ws.id);
  }, () => 'rendered');
}

// ---------------- process 4: generate a wireframe layout ----------------

export async function interpretWireframeCommand(wireframe_command: string): Promise<WireframeRequest> {
  return step('model_2', 'extract → wireframe_request', () => api.wireframeRequest(wireframe_command), json);
}

/** tool translate: wireframe_attributes -> generated_wireframes + generated_types */
export const toWireframes = (attrs: WireframeAttr[]): Wireframe[] => attrs.map((a) => ({ id: uid(), ...a }));

export async function generateWireframes(wireframe_request: WireframeRequest) {
  const ws = store.active;
  const wireframe_attributes = await step('model_3', 'generate~ → wireframe_attributes', () => api.wireframeLayout(ws.room, wireframe_request), (a) => a.map((w) => w.type).join(', '));
  await step('tool', 'translate → generated_wireframes + generated_types', () => {
    store.update((w) => {
      w.room.room_type = wireframe_request.room_type;
      w.view = 'wireframe';
      w.wireframes = toWireframes(wireframe_attributes);
    }, ws.id);
  }, () => 'labeled rectangles on the floor');
}

// ---------------- process 5: draw and arrange wireframes ----------------

/** drawn_area + type_text -> type_request -> drawn_wireframe + drawn_type -> wireframes */
export async function addDrawnWireframe(drawn_area: Vec2[], type_text: string) {
  const ws = store.active;
  const type_request = await step('model_2', 'extract → type_request', () => api.typeRequest(type_text), json);
  const drawn = await step('tool', 'translate → drawn_wireframe + drawn_type', () => {
    const rect = normalizeStroke(drawn_area);
    if (!rect) throw new Error('drawing too small to form a rectangle');
    const c = clampToRoom({ x: rect.x, z: rect.z }, rect.w, rect.d, rect.rotation, ws.room);
    return { id: uid(), type: type_request.type, ...rect, x: c.x, z: c.z, w: +rect.w.toFixed(2), d: +rect.d.toFixed(2) } satisfies Wireframe;
  }, (r) => `${r.type} ${r.w}×${r.d} m @ ${r.rotation}°`);
  await step('tool', 'compose → wireframes + wireframe_types', () => store.update((w) => { w.wireframes.push(drawn); }, ws.id), () => 'added');
}

// ---------------- process 6: convert between wireframes and furnished layouts ----------------

/** tool compose: wireframes + wireframe_types -> furniture_constraints */
export const toConstraints = (wireframes: Wireframe[]): FurnitureConstraint[] =>
  wireframes.map(({ type, x, z, w, d, rotation }) => ({ type, x, z, w, d, rotation }));

export async function convertToFurniture() {
  const ws = store.active;
  if (!ws.wireframes.length) throw new Error('no wireframes to convert');
  const furniture_constraints = await step('tool', 'compose → furniture_constraints', () => toConstraints(ws.wireframes), (c) => `${c.length} constraints`);
  const furniture_attributes = await step('model_3', 'generate~ → furniture_attributes', () => api.constraintFurniture(ws.room, furniture_constraints), (a) => a.map((f) => f.name).join(' · '));
  await step('tool', 'translate → scaffolded_layout', () => store.update((w) => {
    w.view = 'furnished';
    w.furniture = furniture_attributes.map((a) => ({ ...a, id: uid() }));
  }, ws.id), () => 'rendered');
}

/** tool translate (loop back): scaffolded_layout -> the stored wireframes, unchanged. */
export function backToWireframes() {
  store.update((w) => { w.view = 'wireframe'; });
  log('tool', 'translate → wireframes').done('restored arranged wireframes');
}
