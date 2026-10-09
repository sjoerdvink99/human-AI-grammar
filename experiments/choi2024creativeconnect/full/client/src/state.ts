// Board state: mood_board (items with positions), selected_keywords (keyword notes on the board),
// merge selection (merge_keywords, selected_arrangement) and merge results. tool_4 compose lives here.
import type { Arrangement, Draft, MergeResult, ReferenceAnalysis, ReferenceImage } from '../../shared/types.ts';

export interface ImageItem {
  id: string;
  kind: 'image';
  x: number;
  y: number;
  w: number;
  h: number;
  reference: ReferenceImage;
  arrangement: Arrangement;
  captions: { region: string; text: string }[];
  showArrangement: boolean;
}

export type KeywordSource = 'extracted' | 'recommended' | 'manual';

export interface KeywordItem {
  id: string;
  kind: 'keyword';
  x: number;
  y: number;
  text: string;
  source: KeywordSource;
  refId?: string;
}

export type BoardItem = ImageItem | KeywordItem;

export interface BoardState {
  items: BoardItem[]; // mood_board
  version: number; // mood_board version (bumped by every compose / modify)
  selection: string[]; // keyword item ids picked as merge_keywords / recommendation basis
  selectedArrangementRef: string | null; // selected_arrangement (reference id)
  results: MergeResult[];
}

export type Action =
  | { type: 'composeImport'; analysis: ReferenceAnalysis; keywords: string[] }
  | { type: 'composeKeywords'; texts: string[]; source: KeywordSource; refId?: string; anchorIds?: string[] }
  | { type: 'move'; id: string; x: number; y: number }
  | { type: 'remove'; id: string }
  | { type: 'toggleSelect'; id: string }
  | { type: 'setSelection'; ids: string[] }
  | { type: 'selectArrangement'; refId: string | null }
  | { type: 'toggleOverlay'; id: string }
  | { type: 'addResult'; result: MergeResult }
  | { type: 'addMoreSketches'; resultId: string; ideaIndex: number; drafts: Draft[]; usedLayoutIndices: number[] }
  | { type: 'reset' };

export const initialState: BoardState = { items: [], version: 1, selection: [], selectedArrangementRef: null, results: [] };

const uid = () => Math.random().toString(36).slice(2, 10);
const NOTE_H = 34;
const IMAGE_W = 260;

export const keywordItems = (s: BoardState) => s.items.filter((i): i is KeywordItem => i.kind === 'keyword');
export const imageItems = (s: BoardState) => s.items.filter((i): i is ImageItem => i.kind === 'image');

function overlaps(items: BoardItem[], x: number, y: number, w: number, h: number) {
  return items.some((i) => {
    const iw = i.kind === 'image' ? i.w : 150;
    const ih = i.kind === 'image' ? i.h : NOTE_H;
    return x < i.x + iw && x + w > i.x && y < i.y + ih && y + h > i.y;
  });
}

/** Find a free spot for a note near (x, y), scanning downward then rightward. */
function freeSpot(items: BoardItem[], x: number, y: number, w = 150, h = NOTE_H) {
  for (let dx = 0; dx < 1200; dx += 170) {
    for (let dy = 0; dy < 800; dy += NOTE_H + 8) {
      if (!overlaps(items, x + dx, y + dy, w, h)) return { x: x + dx, y: y + dy };
    }
  }
  return { x, y };
}

export function reducer(state: BoardState, action: Action): BoardState {
  switch (action.type) {
    // tool_4 compose (process 1): place the reference and the chosen keywords on the board.
    case 'composeImport': {
      const { reference, arrangement, captions } = action.analysis;
      const h = Math.round((IMAGE_W * reference.height) / reference.width);
      const n = imageItems(state).length;
      const pos = freeSpot(state.items, 40 + (n % 2) * 520, 40 + Math.floor(n / 2) * 420, IMAGE_W + 190, h);
      const img: ImageItem = {
        id: uid(),
        kind: 'image',
        x: pos.x,
        y: pos.y,
        w: IMAGE_W,
        h,
        reference,
        arrangement,
        captions,
        showArrangement: false,
      };
      let items: BoardItem[] = [...state.items, img];
      for (const text of action.keywords) {
        const p = freeSpot(items, img.x + IMAGE_W + 16, img.y);
        items = [...items, { id: uid(), kind: 'keyword', x: p.x, y: p.y, text, source: 'extracted', refId: reference.id }];
      }
      return { ...state, items, version: state.version + 1 };
    }
    // tool_4 compose (processes 2 and 3): add recommended or manual keywords to the board.
    case 'composeKeywords': {
      const existing = new Set(keywordItems(state).map((k) => k.text.toLowerCase()));
      const texts = action.texts.map((t) => t.trim()).filter((t) => t && !existing.has(t.toLowerCase()));
      if (!texts.length) return state;
      let anchor = { x: 40, y: 40 };
      const ref = action.refId && imageItems(state).find((i) => i.reference.id === action.refId);
      const anchors = state.items.filter((i) => action.anchorIds?.includes(i.id));
      if (ref) anchor = { x: ref.x, y: ref.y + ref.h + 12 };
      else if (anchors.length) anchor = { x: Math.max(...anchors.map((a) => a.x)) + 170, y: Math.min(...anchors.map((a) => a.y)) };
      else if (state.items.length) anchor = { x: 40, y: Math.max(...state.items.map((i) => i.y + (i.kind === 'image' ? i.h : NOTE_H))) + 24 };
      let items = state.items;
      const newIds: string[] = [];
      for (const text of texts) {
        const p = freeSpot(items, anchor.x, anchor.y);
        const id = uid();
        newIds.push(id);
        items = [...items, { id, kind: 'keyword', x: p.x, y: p.y, text, source: action.source, refId: action.refId }];
      }
      return { ...state, items, version: state.version + 1 };
    }
    // human modify (process 1): rearrange or remove items on the board.
    case 'move':
      return {
        ...state,
        items: state.items.map((i) => (i.id === action.id ? { ...i, x: Math.max(0, action.x), y: Math.max(0, action.y) } : i)),
        version: state.version + 1,
      };
    case 'remove': {
      const removed = state.items.find((i) => i.id === action.id);
      const items = state.items.filter((i) => i.id !== action.id);
      const arrRef = removed?.kind === 'image' && removed.reference.id === state.selectedArrangementRef ? null : state.selectedArrangementRef;
      return { ...state, items, selection: state.selection.filter((s) => s !== action.id), selectedArrangementRef: arrRef, version: state.version + 1 };
    }
    case 'toggleSelect':
      return {
        ...state,
        selection: state.selection.includes(action.id) ? state.selection.filter((s) => s !== action.id) : [...state.selection, action.id],
      };
    case 'setSelection':
      return { ...state, selection: action.ids };
    case 'selectArrangement':
      return { ...state, selectedArrangementRef: action.refId };
    case 'toggleOverlay':
      return {
        ...state,
        items: state.items.map((i) => (i.id === action.id && i.kind === 'image' ? { ...i, showArrangement: !i.showArrangement } : i)),
      };
    case 'addResult':
      return { ...state, results: [action.result, ...state.results] };
    case 'addMoreSketches':
      return {
        ...state,
        results: state.results.map((r) =>
          r.id !== action.resultId
            ? r
            : {
                ...r,
                usedLayoutIndices: action.usedLayoutIndices,
                ideas: r.ideas.map((idea, i) => (i === action.ideaIndex ? { ...idea, moreSketches: [...idea.moreSketches, ...action.drafts] } : idea)),
              },
        ),
      };
    case 'reset':
      return initialState;
  }
}

const KEY = 'system-x-board';
export function loadState(): BoardState {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? { ...initialState, ...JSON.parse(raw) } : initialState;
  } catch {
    return initialState;
  }
}
export function saveState(s: BoardState) {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    /* quota exceeded: keep working in memory */
  }
}
