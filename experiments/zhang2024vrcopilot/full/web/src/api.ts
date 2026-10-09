// Client for the backend model steps (model_2 / model_3).
import type {
  FurnitureAttr, FurnitureConstraint, FurnitureItem, FurnitureSpec, ObjectRequest, RoomRequest, RoomSpec,
  TypeRequest, Vec2, WireframeAttr, WireframeRequest,
} from '../../shared/types.ts';

async function post<T>(path: string, body: unknown): Promise<T> {
  const res = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({ error: `HTTP ${res.status}` }));
  if (!res.ok) throw new Error(data.error ?? `HTTP ${res.status}`);
  return data as T;
}

export const api = {
  objectRequest: (object_command: string) => post<ObjectRequest>('/api/object-request', { object_command }),
  objectCandidates: (manual_layout: { room: RoomSpec; furniture: FurnitureItem[] }, object_request: ObjectRequest, location: Vec2) =>
    post<FurnitureSpec[]>('/api/object-candidates', { manual_layout, object_request, location }),
  roomRequest: (room_command: string) => post<RoomRequest>('/api/room-request', { room_command }),
  roomFurniture: (room: RoomSpec, room_request: RoomRequest) => post<FurnitureAttr[]>('/api/room-furniture', { room, room_request }),
  wireframeRequest: (wireframe_command: string) => post<WireframeRequest>('/api/wireframe-request', { wireframe_command }),
  wireframeLayout: (room: RoomSpec, wireframe_request: WireframeRequest) => post<WireframeAttr[]>('/api/wireframe-layout', { room, wireframe_request }),
  typeRequest: (type_text: string) => post<TypeRequest>('/api/type-request', { type_text }),
  constraintFurniture: (room: RoomSpec, furniture_constraints: FurnitureConstraint[]) =>
    post<FurnitureAttr[]>('/api/constraint-furniture', { room, furniture_constraints }),
};
