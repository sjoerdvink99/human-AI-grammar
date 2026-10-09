import { create } from 'zustand';
import type { CanvasItem, Crop, GlobalTag, HistoryEntry, Page, Point, Rect, StyleChoice, Tool } from './types.ts';

export const uid = (p = 'i') => `${p}_${Math.random().toString(36).slice(2, 9)}${Date.now().toString(36).slice(-3)}`;

function newPage(name: string, items: CanvasItem[] = [], globalTags: GlobalTag[] = []): Page {
  return {
    id: uid('page'),
    name,
    items,
    globalTags,
    history: [{ t: Date.now(), label: 'start', items }],
  };
}

export interface View {
  x: number; // world coordinate at screen left
  y: number;
  zoom: number;
}

/** A path being drawn or a lens region being dragged; shown in the overlay. */
export interface Draft {
  kind: 'path' | 'rect';
  points: Point[];
  rect?: Rect;
}

/** An in-flight or finished operation the user sees in the activity list. */
export interface Activity {
  id: string;
  label: string;
  status: 'running' | 'done' | 'error';
  error?: string;
  /** stroke_prompts, stamp_prompt etc. made visible */
  detail?: string;
}

interface State {
  pages: Page[];
  pageId: string;
  tool: Tool;
  selection: string[];
  styleChoice: StyleChoice;
  view: View;
  draft: Draft | null;
  /** lens regions / path overlays kept visible while generating */
  pendingOverlays: { id: string; draft: Draft }[];
  hoverId: string | null;
  provenanceOn: boolean;
  refineItemId: string | null;
  crops: Crop[];
  composerOpen: boolean;
  timelineOpen: boolean;
  augmentedPrompt: string;
  useAugmented: boolean;
  activities: Activity[];
  drawColor: string;
  drawWidth: number;

  page(): Page;
  setTool(t: Tool): void;
  setSelection(ids: string[]): void;
  setView(v: View): void;
  setDraft(d: Draft | null): void;
  addOverlay(id: string, d: Draft): void;
  removeOverlay(id: string): void;
  setHover(id: string | null): void;
  set<K extends keyof State>(k: K, v: State[K]): void;

  addItems(items: CanvasItem[]): void;
  updateItem(id: string, patch: Partial<CanvasItem>): void;
  updateItems(fn: (it: CanvasItem) => CanvasItem): void;
  removeItems(ids: string[]): void;
  /** record a moment in history_data */
  commit(label: string): void;

  addGlobalTag(text: string): void;
  removeGlobalTag(id: string): void;

  addCrop(c: Crop): void;
  removeCrop(id: string): void;

  /** process 11 tool compose: new page from history moment */
  branchFromMoment(moment: number): void;
  switchPage(id: string): void;
  renamePage(id: string, name: string): void;
  newBlankPage(): void;

  startActivity(label: string, detail?: string): string;
  endActivity(id: string, error?: string): void;
}

const first = newPage('Canvas 1');

export const useStore = create<State>((set, get) => ({
  pages: [first],
  pageId: first.id,
  tool: 'select',
  selection: [],
  styleChoice: 'pencil sketch',
  view: { x: -100, y: -80, zoom: 1 },
  draft: null,
  pendingOverlays: [],
  hoverId: null,
  provenanceOn: true,
  refineItemId: null,
  crops: [],
  composerOpen: false,
  timelineOpen: false,
  augmentedPrompt: '',
  useAugmented: false,
  activities: [],
  drawColor: '#222222',
  drawWidth: 3,

  page: () => get().pages.find((p) => p.id === get().pageId)!,
  setTool: (tool) => set({ tool, draft: null, refineItemId: tool === 'select' ? get().refineItemId : null }),
  setSelection: (selection) => set({ selection }),
  setView: (view) => set({ view }),
  setDraft: (draft) => set({ draft }),
  addOverlay: (id, draft) => set({ pendingOverlays: [...get().pendingOverlays, { id, draft }] }),
  removeOverlay: (id) => set({ pendingOverlays: get().pendingOverlays.filter((o) => o.id !== id) }),
  setHover: (hoverId) => set({ hoverId }),
  set: (k, v) => set({ [k]: v } as Partial<State>),

  addItems: (items) => mutatePage(set, get, (p) => ({ ...p, items: [...p.items, ...items] })),
  updateItem: (id, patch) =>
    mutatePage(set, get, (p) => ({
      ...p,
      items: p.items.map((i) => (i.id === id ? ({ ...i, ...patch } as CanvasItem) : i)),
    })),
  updateItems: (fn) => mutatePage(set, get, (p) => ({ ...p, items: p.items.map(fn) })),
  removeItems: (ids) => {
    mutatePage(set, get, (p) => ({ ...p, items: p.items.filter((i) => !ids.includes(i.id)) }));
    set({ selection: get().selection.filter((s) => !ids.includes(s)) });
  },
  commit: (label) =>
    mutatePage(set, get, (p) => {
      const items = p.items.filter((i) => i.kind !== 'image' || i.status === 'ready');
      const last = p.history[p.history.length - 1];
      if (last && last.items.length === items.length && last.items.every((it, k) => it === items[k])) return p;
      const entry: HistoryEntry = { t: Date.now(), label, items };
      return { ...p, history: [...p.history, entry] };
    }),

  addGlobalTag: (text) =>
    mutatePage(set, get, (p) => ({ ...p, globalTags: [...p.globalTags, { id: uid('g'), text }] })),
  removeGlobalTag: (id) =>
    mutatePage(set, get, (p) => ({ ...p, globalTags: p.globalTags.filter((g) => g.id !== id) })),

  addCrop: (c) => set({ crops: [...get().crops, c] }),
  removeCrop: (id) => set({ crops: get().crops.filter((c) => c.id !== id) }),

  branchFromMoment: (moment) => {
    const src = get().page();
    const entry = src.history[moment];
    if (!entry) return;
    const page = newPage(`${src.name} ↳ ${moment}`, entry.items, src.globalTags);
    page.branchedFrom = { pageId: src.id, moment };
    set({ pages: [...get().pages, page], pageId: page.id, selection: [], timelineOpen: false });
  },
  switchPage: (id) => set({ pageId: id, selection: [], refineItemId: null }),
  renamePage: (id, name) => set({ pages: get().pages.map((p) => (p.id === id ? { ...p, name } : p)) }),
  newBlankPage: () => {
    const page = newPage(`Canvas ${get().pages.length + 1}`);
    set({ pages: [...get().pages, page], pageId: page.id, selection: [] });
  },

  startActivity: (label, detail) => {
    const id = uid('act');
    set({ activities: [{ id, label, status: 'running' as const, detail }, ...get().activities].slice(0, 30) });
    return id;
  },
  endActivity: (id, error) =>
    set({
      activities: get().activities.map((a) => (a.id === id ? { ...a, status: error ? 'error' : 'done', error } : a)),
    }),
}));

type SetFn = (p: Partial<State>) => void;
function mutatePage(set: SetFn, get: () => State, fn: (p: Page) => Page) {
  const { pages, pageId } = get();
  set({ pages: pages.map((p) => (p.id === pageId ? fn(p) : p)) });
}

/** Items of the current page; use inside components. */
export const usePage = () => useStore((s) => s.pages.find((p) => p.id === s.pageId)!);

// ------------------------------------------------------------------ persistence (localStorage)

const KEY = 'systemx.v1';

interface Persisted {
  pool: CanvasItem[];
  pages: (Omit<Page, 'items' | 'history'> & { items: number[]; history: { t: number; label: string; items: number[] }[] })[];
  pageId: string;
  styleChoice: StyleChoice;
  augmentedPrompt: string;
}

function serialize(s: State): Persisted {
  // items are immutable; history shares references, so pool them by identity
  const pool: CanvasItem[] = [];
  const index = new Map<CanvasItem, number>();
  const ref = (it: CanvasItem) => {
    let k = index.get(it);
    if (k === undefined) {
      k = pool.length;
      pool.push(it);
      index.set(it, k);
    }
    return k;
  };
  const ready = (it: CanvasItem) => it.kind !== 'image' || it.status === 'ready';
  return {
    pool,
    pages: s.pages.map((p) => ({
      ...p,
      items: p.items.filter(ready).map(ref),
      history: p.history.map((h) => ({ t: h.t, label: h.label, items: h.items.map(ref) })),
    })),
    pageId: s.pageId,
    styleChoice: s.styleChoice,
    augmentedPrompt: s.augmentedPrompt,
  };
}

export function loadPersisted() {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return;
    const d = JSON.parse(raw) as Persisted;
    const pages: Page[] = d.pages.map((p) => ({
      ...p,
      items: p.items.map((k) => d.pool[k]),
      history: p.history.map((h) => ({ ...h, items: h.items.map((k) => d.pool[k]) })),
    }));
    if (!pages.length) return;
    useStore.setState({
      pages,
      pageId: pages.some((p) => p.id === d.pageId) ? d.pageId : pages[0].id,
      styleChoice: d.styleChoice ?? 'pencil sketch',
      augmentedPrompt: d.augmentedPrompt ?? '',
    });
  } catch (e) {
    console.warn('could not load saved canvas', e);
  }
}

let saveTimer: ReturnType<typeof setTimeout> | undefined;
export function startPersistence(onError: (msg: string) => void) {
  useStore.subscribe((s, prev) => {
    if (s.pages === prev.pages && s.pageId === prev.pageId && s.augmentedPrompt === prev.augmentedPrompt) return;
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      try {
        localStorage.setItem(KEY, JSON.stringify(serialize(useStore.getState())));
      } catch {
        onError('Could not save to localStorage (storage full?). Your canvas is still in memory.');
      }
    }, 600);
  });
}

export function resetAll() {
  localStorage.removeItem(KEY);
  location.reload();
}
