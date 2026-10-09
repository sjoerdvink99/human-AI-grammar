import { createContext, useContext, useEffect, useReducer, type Dispatch, type ReactNode } from 'react';
import type { ComparisonCard, DocCard, HierarchyGroup, HierarchyNode, Sketch } from '../types';
import { uid } from '../tools/composeCard';

/**
 * Application state. Collections are the design's starred representations:
 * sketches (sketches_n*), cards (documentation_cards_n*), hierarchy (documentation_hierarchy_n).
 * Updates create new objects; the version suffix of the design maps to successive values here.
 */
export interface AppState {
  chartId: string;
  sketches: Sketch[];
  cards: DocCard[];
  hierarchy: HierarchyGroup;
  /** process 4 selected_cards */
  selectedCardIds: string[];
  /** process 6 selected_card */
  selectedCardId: string | null;
}

export type Action =
  | { type: 'setChart'; chartId: string }
  | { type: 'addCard'; card: DocCard; sketch: Sketch }
  | { type: 'updateCard'; id: string; patch: Partial<Omit<DocCard, 'id'>> }
  | { type: 'setComparisons'; id: string; comparisons: ComparisonCard[] }
  | { type: 'deleteCard'; id: string }
  | { type: 'updateSketch'; id: string; patch: Partial<Omit<Sketch, 'id'>> }
  | { type: 'toggleSelectCard'; id: string }
  | { type: 'clearSelectedCards' }
  | { type: 'selectCard'; id: string | null }
  | { type: 'groupSelected'; title: string }
  | { type: 'renameGroup'; id: string; title: string }
  | { type: 'ungroup'; id: string }
  | { type: 'moveNode'; nodeKey: string; targetGroupId: string; index?: number }
  | { type: 'removeFromHierarchy'; nodeKey: string }
  | { type: 'reset' };

const ROOT_ID = 'root';
const emptyRoot = (): HierarchyGroup => ({ kind: 'group', id: ROOT_ID, title: 'Documentation', children: [] });

export const nodeKey = (n: HierarchyNode) => (n.kind === 'group' ? `g:${n.id}` : `c:${n.cardId}`);

/** remove a node anywhere in the tree; returns [newTree, removedNode] */
function detach(g: HierarchyGroup, key: string): [HierarchyGroup, HierarchyNode | null] {
  let removed: HierarchyNode | null = null;
  const children: HierarchyNode[] = [];
  for (const c of g.children) {
    if (nodeKey(c) === key) {
      removed = c;
      continue;
    }
    if (c.kind === 'group') {
      const [ng, r] = detach(c, key);
      if (r) removed = r;
      children.push(ng);
    } else children.push(c);
  }
  return [{ ...g, children }, removed];
}

function mapGroup(g: HierarchyGroup, id: string, f: (g: HierarchyGroup) => HierarchyGroup): HierarchyGroup {
  if (g.id === id) return f(g);
  return { ...g, children: g.children.map((c) => (c.kind === 'group' ? mapGroup(c, id, f) : c)) };
}

function containsGroup(g: HierarchyGroup, id: string): boolean {
  return g.id === id || g.children.some((c) => c.kind === 'group' && containsGroup(c, id));
}

export function cardIdsIn(g: HierarchyGroup): string[] {
  return g.children.flatMap((c) => (c.kind === 'card' ? [c.cardId] : cardIdsIn(c)));
}

function reducer(s: AppState, a: Action): AppState {
  switch (a.type) {
    case 'setChart':
      return { ...s, chartId: a.chartId, selectedCardId: null, selectedCardIds: [] };
    case 'addCard':
      return { ...s, cards: [...s.cards, a.card], sketches: [...s.sketches, a.sketch] };
    case 'updateCard':
      return { ...s, cards: s.cards.map((c) => (c.id === a.id ? { ...c, ...a.patch } : c)) };
    case 'setComparisons':
      return { ...s, cards: s.cards.map((c) => (c.id === a.id ? { ...c, comparisons: a.comparisons } : c)) };
    case 'deleteCard': {
      const card = s.cards.find((c) => c.id === a.id);
      const [h] = detach(s.hierarchy, `c:${a.id}`);
      return {
        ...s,
        cards: s.cards.filter((c) => c.id !== a.id),
        sketches: s.sketches.filter((k) => k.id !== card?.sketchId),
        hierarchy: h,
        selectedCardIds: s.selectedCardIds.filter((x) => x !== a.id),
        selectedCardId: s.selectedCardId === a.id ? null : s.selectedCardId,
      };
    }
    case 'updateSketch':
      return { ...s, sketches: s.sketches.map((k) => (k.id === a.id ? { ...k, ...a.patch } : k)) };
    case 'toggleSelectCard':
      return {
        ...s,
        selectedCardIds: s.selectedCardIds.includes(a.id)
          ? s.selectedCardIds.filter((x) => x !== a.id)
          : [...s.selectedCardIds, a.id],
      };
    case 'clearSelectedCards':
      return { ...s, selectedCardIds: [] };
    case 'selectCard':
      return { ...s, selectedCardId: a.id };
    case 'groupSelected': {
      if (s.selectedCardIds.length === 0) return s;
      let h = s.hierarchy;
      for (const id of s.selectedCardIds) h = detach(h, `c:${id}`)[0];
      const group: HierarchyGroup = {
        kind: 'group',
        id: uid('group'),
        title: a.title,
        children: s.selectedCardIds.map((cardId) => ({ kind: 'card' as const, cardId })),
      };
      return { ...s, hierarchy: { ...h, children: [...h.children, group] }, selectedCardIds: [] };
    }
    case 'renameGroup':
      return { ...s, hierarchy: mapGroup(s.hierarchy, a.id, (g) => ({ ...g, title: a.title })) };
    case 'ungroup': {
      // dissolve a group: its children move up to its parent, in its place
      const lift = (g: HierarchyGroup): HierarchyGroup => ({
        ...g,
        children: g.children.flatMap((c) =>
          c.kind === 'group' ? (c.id === a.id ? c.children : [lift(c)]) : [c],
        ),
      });
      return { ...s, hierarchy: lift(s.hierarchy) };
    }
    case 'moveNode': {
      if (a.nodeKey === `g:${a.targetGroupId}`) return s;
      // forbid moving a group into its own descendant
      const findGroup = (g: HierarchyGroup, id: string): HierarchyGroup | null => {
        if (g.id === id) return g;
        for (const c of g.children) if (c.kind === 'group') { const r = findGroup(c, id); if (r) return r; }
        return null;
      };
      if (a.nodeKey.startsWith('g:')) {
        const moving = findGroup(s.hierarchy, a.nodeKey.slice(2));
        if (moving && containsGroup(moving, a.targetGroupId)) return s;
      }
      let [h, node] = detach(s.hierarchy, a.nodeKey);
      if (!node && a.nodeKey.startsWith('c:')) node = { kind: 'card', cardId: a.nodeKey.slice(2) };
      if (!node) return s;
      const n = node;
      h = mapGroup(h, a.targetGroupId, (g) => {
        const children = [...g.children];
        children.splice(a.index ?? children.length, 0, n);
        return { ...g, children };
      });
      return { ...s, hierarchy: h };
    }
    case 'removeFromHierarchy':
      return { ...s, hierarchy: detach(s.hierarchy, a.nodeKey)[0] };
    case 'reset':
      return initial(s.chartId);
  }
}

const KEY = 'system-x-state-v1';
const initial = (chartId: string): AppState => ({
  chartId,
  sketches: [],
  cards: [],
  hierarchy: emptyRoot(),
  selectedCardIds: [],
  selectedCardId: null,
});

function load(defaultChart: string): AppState {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return { ...initial(defaultChart), ...JSON.parse(raw), selectedCardIds: [], selectedCardId: null };
  } catch {
    /* ignore corrupt storage */
  }
  return initial(defaultChart);
}

const Ctx = createContext<{ state: AppState; dispatch: Dispatch<Action> } | null>(null);

export function StoreProvider({ children, defaultChart }: { children: ReactNode; defaultChart: string }) {
  const [state, dispatch] = useReducer(reducer, defaultChart, load);
  useEffect(() => {
    const { selectedCardIds: _a, selectedCardId: _b, ...persist } = state;
    localStorage.setItem(KEY, JSON.stringify(persist));
  }, [state]);
  return <Ctx.Provider value={{ state, dispatch }}>{children}</Ctx.Provider>;
}

export function useStore() {
  const v = useContext(Ctx);
  if (!v) throw new Error('useStore outside provider');
  return v;
}

export { reducer as _reducerForTests, initial as _initialForTests };
