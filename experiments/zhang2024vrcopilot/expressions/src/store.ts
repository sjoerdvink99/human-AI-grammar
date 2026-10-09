// Application state: workspaces (P8) each holding room, manual/automatic/scaffolded layouts and wireframes.
import type { FurnitureSpec } from '../shared/schemas';
import { clampItem, clampZone, pasteItems, uid } from './tools';
import type { FurnitureItem, Layout, LayoutKey, Mode, Point, Rect, Room, WireStage, Workspace, Zone } from './types';

export interface AppState {
  workspaces: Workspace[];
  /** active_workspace: selection categorical */
  activeWorkspaceId: string;
  mode: Mode;
  wireStage: WireStage;
  /** ids of selected furniture items (in the current layout) or a selected zone */
  selection: string[];
  selectedZoneId: string | null;
  /** copied_furniture: selection spatial* */
  clipboard: FurnitureItem[];
  /** location: selection spatial (P1) */
  location: Point | null;
  /** drawn_area: artifact spatial (P5) */
  drawnArea: Rect | null;
  /** catalog_choice: artifact visual (P2) */
  catalogChoice: FurnitureSpec | null;
  voiceFeedback: boolean;
}

export const newWorkspace = (name: string, room: Room = { width: 500, depth: 400 }): Workspace => ({
  id: uid('w'),
  name,
  room,
  manualLayout: [],
  automaticLayout: [],
  wireframes: [],
  scaffoldedLayout: [],
  scaffoldHistory: [],
});

export function initialState(): AppState {
  try {
    const saved = localStorage.getItem('room-layout-state');
    if (saved) {
      const s = JSON.parse(saved) as AppState;
      if (s.workspaces?.length) return { ...s, selection: [], selectedZoneId: null, location: null, drawnArea: null, catalogChoice: null };
    }
  } catch { /* ignore */ }
  const w = newWorkspace('Workspace 1');
  return {
    workspaces: [w],
    activeWorkspaceId: w.id,
    mode: 'manual',
    wireStage: 'zones',
    selection: [],
    selectedZoneId: null,
    clipboard: [],
    location: null,
    drawnArea: null,
    catalogChoice: null,
    voiceFeedback: true,
  };
}

export function persist(s: AppState) {
  const { workspaces, activeWorkspaceId, mode, wireStage, clipboard, voiceFeedback } = s;
  localStorage.setItem('room-layout-state', JSON.stringify({ workspaces, activeWorkspaceId, mode, wireStage, clipboard, voiceFeedback }));
}

export const activeWorkspace = (s: AppState) => s.workspaces.find((w) => w.id === s.activeWorkspaceId) ?? s.workspaces[0];

/** which layout the canvas edits in the current mode, or null when editing zones */
export function currentLayoutKey(s: Pick<AppState, 'mode' | 'wireStage'>): LayoutKey | null {
  if (s.mode === 'manual') return 'manualLayout';
  if (s.mode === 'automatic') return 'automaticLayout';
  return s.wireStage === 'furniture' ? 'scaffoldedLayout' : null;
}

export type Action =
  | { type: 'addWorkspace' }
  | { type: 'duplicateWorkspace' }
  | { type: 'deleteWorkspace'; id: string }
  | { type: 'renameWorkspace'; id: string; name: string }
  | { type: 'selectWorkspace'; id: string }
  | { type: 'setMode'; mode: Mode }
  | { type: 'setWireStage'; stage: WireStage }
  | { type: 'setRoom'; room: Room }
  | { type: 'setLayout'; key: LayoutKey; layout: Layout }
  | { type: 'addItems'; key: LayoutKey; items: FurnitureItem[] }
  | { type: 'updateItem'; key: LayoutKey; id: string; patch: Partial<FurnitureItem> }
  | { type: 'removeItems'; key: LayoutKey; ids: string[] }
  | { type: 'rotateItems'; key: LayoutKey; ids: string[] }
  | { type: 'setZones'; zones: Zone[] }
  | { type: 'addZone'; zone: Zone }
  | { type: 'updateZone'; id: string; patch: Partial<Zone> }
  | { type: 'removeZone'; id: string }
  | { type: 'selectItems'; ids: string[] }
  | { type: 'selectZone'; id: string | null }
  | { type: 'setLocation'; location: Point | null }
  | { type: 'setDrawnArea'; area: Rect | null }
  | { type: 'setCatalogChoice'; spec: FurnitureSpec | null }
  | { type: 'copy' }
  | { type: 'paste' }
  | { type: 'commitScaffold'; layout: Layout }
  | { type: 'restoreScaffold'; index: number }
  | { type: 'toggleVoiceFeedback' };

const mapActive = (s: AppState, f: (w: Workspace) => Workspace): AppState => ({
  ...s,
  workspaces: s.workspaces.map((w) => (w.id === s.activeWorkspaceId ? f(w) : w)),
});

const clearTransient = { selection: [] as string[], selectedZoneId: null, location: null, drawnArea: null };

export function reducer(s: AppState, a: Action): AppState {
  switch (a.type) {
    case 'addWorkspace': {
      const w = newWorkspace(`Workspace ${s.workspaces.length + 1}`, { ...activeWorkspace(s).room });
      return { ...s, ...clearTransient, workspaces: [...s.workspaces, w], activeWorkspaceId: w.id };
    }
    case 'duplicateWorkspace': {
      const src = activeWorkspace(s);
      const w: Workspace = { ...structuredClone(src), id: uid('w'), name: `${src.name} copy` };
      return { ...s, ...clearTransient, workspaces: [...s.workspaces, w], activeWorkspaceId: w.id };
    }
    case 'deleteWorkspace': {
      if (s.workspaces.length <= 1) return s;
      const workspaces = s.workspaces.filter((w) => w.id !== a.id);
      return { ...s, ...clearTransient, workspaces, activeWorkspaceId: s.activeWorkspaceId === a.id ? workspaces[0].id : s.activeWorkspaceId };
    }
    case 'renameWorkspace':
      return { ...s, workspaces: s.workspaces.map((w) => (w.id === a.id ? { ...w, name: a.name } : w)) };
    case 'selectWorkspace':
      return { ...s, ...clearTransient, activeWorkspaceId: a.id };
    case 'setMode':
      return { ...s, ...clearTransient, catalogChoice: null, mode: a.mode };
    case 'setWireStage':
      return { ...s, ...clearTransient, wireStage: a.stage };
    case 'setRoom':
      return mapActive(s, (w) => {
        const room = { width: Math.max(150, Math.round(a.room.width)), depth: Math.max(150, Math.round(a.room.depth)) };
        return {
          ...w,
          room,
          manualLayout: w.manualLayout.map((i) => clampItem(i, room)),
          automaticLayout: w.automaticLayout.map((i) => clampItem(i, room)),
          scaffoldedLayout: w.scaffoldedLayout.map((i) => clampItem(i, room)),
          wireframes: w.wireframes.map((z) => clampZone(z, room)),
        };
      });
    case 'setLayout':
      return mapActive({ ...s, selection: [] }, (w) => ({ ...w, [a.key]: a.layout }));
    case 'addItems':
      return mapActive({ ...s, selection: a.items.map((i) => i.id) }, (w) => ({ ...w, [a.key]: [...w[a.key], ...a.items] }));
    case 'updateItem':
      return mapActive(s, (w) => ({
        ...w,
        [a.key]: w[a.key].map((i) => (i.id === a.id ? clampItem({ ...i, ...a.patch }, w.room) : i)),
      }));
    case 'removeItems':
      return mapActive({ ...s, selection: [] }, (w) => ({ ...w, [a.key]: w[a.key].filter((i) => !a.ids.includes(i.id)) }));
    case 'rotateItems':
      return mapActive(s, (w) => ({
        ...w,
        [a.key]: w[a.key].map((i) => (a.ids.includes(i.id) ? clampItem({ ...i, rotation: (i.rotation + 90) % 360 }, w.room) : i)),
      }));
    case 'setZones':
      return mapActive({ ...s, selectedZoneId: null }, (w) => ({ ...w, wireframes: a.zones }));
    case 'addZone':
      return mapActive({ ...s, selectedZoneId: a.zone.id, drawnArea: null }, (w) => ({ ...w, wireframes: [...w.wireframes, a.zone] }));
    case 'updateZone':
      return mapActive(s, (w) => ({
        ...w,
        wireframes: w.wireframes.map((z) => (z.id === a.id ? clampZone({ ...z, ...a.patch }, w.room) : z)),
      }));
    case 'removeZone':
      return mapActive({ ...s, selectedZoneId: null }, (w) => ({ ...w, wireframes: w.wireframes.filter((z) => z.id !== a.id) }));
    case 'selectItems':
      return { ...s, selection: a.ids, selectedZoneId: null };
    case 'selectZone':
      return { ...s, selectedZoneId: a.id, selection: [] };
    case 'setLocation':
      return { ...s, location: a.location };
    case 'setDrawnArea':
      return { ...s, drawnArea: a.area, selectedZoneId: null };
    case 'setCatalogChoice':
      return { ...s, catalogChoice: a.spec };
    case 'copy': {
      const key = currentLayoutKey(s);
      if (!key) return s;
      const items = activeWorkspace(s)[key].filter((i) => s.selection.includes(i.id));
      return items.length ? { ...s, clipboard: structuredClone(items) } : s;
    }
    case 'paste': {
      const key = currentLayoutKey(s);
      if (!key || !s.clipboard.length) return s;
      const w = activeWorkspace(s);
      // offset when pasting back into the workspace the items came from (avoid exact overlap)
      const overlaps = s.clipboard.some((c) => w[key].some((i) => i.x === c.x && i.y === c.y && i.name === c.name));
      const items = pasteItems(s.clipboard, w.room, overlaps ? 20 : 0);
      return reducer(s, { type: 'addItems', key, items });
    }
    case 'commitScaffold':
      return mapActive({ ...s, selection: [] }, (w) => ({
        ...w,
        scaffoldHistory: w.scaffoldedLayout.length
          ? [...w.scaffoldHistory, { at: Date.now(), layout: w.scaffoldedLayout }]
          : w.scaffoldHistory,
        scaffoldedLayout: a.layout,
      }));
    case 'restoreScaffold':
      return mapActive({ ...s, selection: [] }, (w) => {
        const h = w.scaffoldHistory[a.index];
        if (!h) return w;
        const history = w.scaffoldHistory.filter((_, i) => i !== a.index);
        if (w.scaffoldedLayout.length) history.push({ at: Date.now(), layout: w.scaffoldedLayout });
        return { ...w, scaffoldedLayout: h.layout, scaffoldHistory: history };
      });
    case 'toggleVoiceFeedback':
      return { ...s, voiceFeedback: !s.voiceFeedback };
  }
}
