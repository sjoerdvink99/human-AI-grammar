// Client for the model steps exposed by the server (model_2 extract, model_3 generate).
import type {
  FurnitureAttributes, FurnitureConstraint, FurnitureSpec, ObjectRequest, RoomRequest,
  TypeRequest, WireframeRequest, ZoneSpec,
} from '../shared/schemas';
import type { Layout, Point, Room } from './types';

async function post<T>(url: string, body: unknown): Promise<T> {
  const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({ error: `HTTP ${res.status}` }));
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data as T;
}

export const api = {
  extractObjectRequest: (objectCommand: string) => post<ObjectRequest>('/api/extract/object', { objectCommand }),
  generateObjectCandidates: (room: Room, layout: Layout, objectRequest: ObjectRequest, location: Point) =>
    post<FurnitureSpec[]>('/api/generate/candidates', { room, layout, objectRequest, location }),
  extractRoomRequest: (roomCommand: string) => post<RoomRequest>('/api/extract/room', { roomCommand }),
  generateRoomLayout: (room: Room, roomRequest: RoomRequest) =>
    post<FurnitureAttributes[]>('/api/generate/room-layout', { room, roomRequest }),
  extractWireframeRequest: (wireframeCommand: string) => post<WireframeRequest>('/api/extract/wireframe', { wireframeCommand }),
  generateWireframes: (room: Room, wireframeRequest: WireframeRequest) =>
    post<ZoneSpec[]>('/api/generate/wireframes', { room, wireframeRequest }),
  extractTypeRequest: (typeText: string) => post<TypeRequest>('/api/extract/type', { typeText }),
  generateZoneFurniture: (furnitureConstraints: FurnitureConstraint[]) =>
    post<FurnitureAttributes[]>('/api/generate/zone-furniture', { furnitureConstraints }),
};
