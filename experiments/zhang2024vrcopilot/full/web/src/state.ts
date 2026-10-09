// Application state: workspaces (process 8), the active workspace, the clipboard of copied furniture.
import { uid, type FurnitureItem, type RoomSpec, type Workspace } from '../../shared/types.ts';
import { clampToRoom } from '../../shared/geometry.ts';

const KEY = 'system-x-workspaces-v1';

export const newRoom = (): RoomSpec => ({ width: 6, depth: 5, height: 2.7, room_type: 'room' });
export const newWorkspace = (name: string, room = newRoom()): Workspace => ({ id: uid(), name, room, view: 'furnished', furniture: [], wireframes: [] });

type Listener = () => void;

class Store {
  workspaces: Workspace[];
  activeId: string;
  /** copied_furniture */
  clipboard: FurnitureItem[] = [];
  private listeners = new Set<Listener>();

  constructor() {
    let loaded: { workspaces: Workspace[]; activeId: string } | null = null;
    try { loaded = JSON.parse(localStorage.getItem(KEY) ?? 'null'); } catch { /* ignore */ }
    if (loaded?.workspaces?.length) { this.workspaces = loaded.workspaces; this.activeId = loaded.activeId; }
    else { const w = newWorkspace('Room A'); this.workspaces = [w]; this.activeId = w.id; }
    if (!this.workspaces.some((w) => w.id === this.activeId)) this.activeId = this.workspaces[0].id;
  }

  get active(): Workspace { return this.workspaces.find((w) => w.id === this.activeId)!; }

  subscribe(l: Listener) { this.listeners.add(l); return () => this.listeners.delete(l); }

  /** Commit a change and notify views. */
  commit() {
    localStorage.setItem(KEY, JSON.stringify({ workspaces: this.workspaces, activeId: this.activeId }));
    this.listeners.forEach((l) => l());
  }

  update(fn: (w: Workspace) => void, id = this.activeId) {
    const w = this.workspaces.find((x) => x.id === id);
    if (w) { fn(w); this.commit(); }
  }

  /** active_workspace: human select */
  setActive(id: string) { this.activeId = id; this.commit(); }

  addWorkspace(copyFrom?: Workspace) {
    const n = String.fromCharCode(65 + (this.workspaces.length % 26));
    const w = copyFrom ? { ...structuredClone(copyFrom), id: uid(), name: `${copyFrom.name} copy` } : newWorkspace(`Room ${n}`);
    this.workspaces.push(w);
    this.activeId = w.id;
    this.commit();
  }

  removeWorkspace(id: string) {
    if (this.workspaces.length <= 1) return;
    this.workspaces = this.workspaces.filter((w) => w.id !== id);
    if (this.activeId === id) this.activeId = this.workspaces[0].id;
    this.commit();
  }

  /** copied_furniture: human select */
  copy(items: FurnitureItem[]) { this.clipboard = structuredClone(items); this.listeners.forEach((l) => l()); }

  /** human compose: paste copied furniture into a workspace (workspaces_1 -> workspaces_2). */
  paste(targetId = this.activeId) {
    if (!this.clipboard.length) return;
    this.update((w) => {
      const sameIds = new Set(w.furniture.map((f) => f.id));
      for (const f of this.clipboard) {
        const offset = sameIds.has(f.id) ? 0.3 : 0;
        const position = clampToRoom({ x: f.position.x + offset, z: f.position.z + offset }, f.size.w, f.size.d, f.rotation, w.room);
        w.furniture.push({ ...structuredClone(f), id: uid(), position });
      }
      w.view = 'furnished';
    }, targetId);
  }
}

export const store = new Store();
