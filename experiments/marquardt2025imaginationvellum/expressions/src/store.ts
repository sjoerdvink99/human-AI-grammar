import { useSyncExternalStore } from 'react';
import type { Board, Point, Provenance, Rect, Sketch, Style, TagWeight, AnyRequest, GenerateKind, ModifyKind } from './types.ts';
import { fitInto } from './geometry.ts';
import { viewBoxOf } from './svgutil.ts';
import type { Part } from './compose.ts';
import { api } from './api.ts';

export type Tool =
  | 'pen' | 'tag' | 'select' | 'generate' | 'semantic' | 'transform' | 'variation' | 'style' | 'stamp' | 'lens' | 'remix';

/** history_data entry: a committed version of the canvas. */
export interface Snapshot { id: string; label: string; time: number; branch: number; board: Board }
export interface Branch { id: number; from: string | null }

/** A guide drawn on the board while/after a path step: the path plus its samples and tag weights (shown as bars). */
export interface Guide { tool: Tool; points: Point[]; samples: { p: Point; weights?: TagWeight[]; note?: string }[] }

export interface State {
  board: Board;
  svgs: Record<string, string>;
  archive: Record<string, Sketch>; // every sketch ever made, for provenance (P12)
  history: Snapshot[];
  branches: Branch[];
  currentBranch: number;
  tool: Tool;
  style: Style;
  sampleCount: number;
  selection: string[];
  parts: Part[];
  guide: Guide | null;
  sourceSelection: Rect | null;
  augmentedPrompt: string | null;
  expanding: boolean;
  showStrokes: boolean;
  toast: string | null;
  redrawTarget: string | null;
  composerOpen: boolean;
  moment: string | null;
}

const STORAGE_KEY = 'system-x-state-v1';
const PERSISTED: (keyof State)[] = ['board', 'svgs', 'archive', 'history', 'branches', 'currentBranch', 'style', 'sampleCount', 'augmentedPrompt', 'showStrokes'];

const emptyBoard = (): Board => ({ strokes: [], sketches: [], localTags: [], globalTags: [] });

function initial(): State {
  const base: State = {
    board: emptyBoard(), svgs: {}, archive: {}, history: [], branches: [{ id: 0, from: null }], currentBranch: 0,
    tool: 'pen', style: 'line art', sampleCount: 4, selection: [], parts: [], guide: null, sourceSelection: null,
    augmentedPrompt: null, expanding: false, showStrokes: true, toast: null, redrawTarget: null, composerOpen: false, moment: null,
  };
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null');
    if (saved) {
      const s = { ...base, ...saved } as State;
      // Pending jobs do not survive a reload.
      s.board = { ...s.board, sketches: s.board.sketches.filter((k) => !k.pending) };
      return s;
    }
  } catch { /* ignore */ }
  base.history = [{ id: uid(), label: 'empty canvas', time: Date.now(), branch: 0, board: emptyBoard() }];
  return base;
}

let state: State = initial();
const listeners = new Set<() => void>();
let saveTimer: ReturnType<typeof setTimeout> | undefined;

export function getState() { return state; }
export function setState(patch: Partial<State> | ((s: State) => Partial<State>)) {
  const p = typeof patch === 'function' ? patch(state) : patch;
  state = { ...state, ...p };
  listeners.forEach((l) => l());
  clearTimeout(saveTimer);
  saveTimer = setTimeout(save, 300);
}
function save() {
  const out: Partial<State> = {};
  for (const k of PERSISTED) (out as Record<string, unknown>)[k] = state[k];
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(out)); } catch { toast('Could not save to localStorage (full?)'); }
}
export function useStore<T>(sel: (s: State) => T): T {
  return useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l); }, () => sel(state));
}

export function uid() { return Math.random().toString(36).slice(2, 10); }

let toastTimer: ReturnType<typeof setTimeout> | undefined;
export function toast(msg: string) {
  setState({ toast: msg });
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => setState({ toast: null }), 4000);
}

export function updateBoard(fn: (b: Board) => Board) {
  setState((s) => ({ board: fn(s.board) }));
}

/** Commit the current board as a new version in history (P11's history_data). */
export function commit(label: string) {
  setState((s) => {
    const board: Board = { ...s.board, sketches: s.board.sketches.filter((k) => !k.pending && k.svgId) };
    const snap = { id: uid(), label, time: Date.now(), branch: s.currentBranch, board: structuredClone(board) };
    const last = s.history[s.history.length - 1];
    // Merge rapid repeats of the same human edit (e.g. many strokes) into one history entry.
    const merge = last && last.label === label && last.branch === s.currentBranch && snap.time - last.time < 4000
      && ['draw', 'move', 'resize'].includes(label);
    const history = merge ? [...s.history.slice(0, -1), { ...snap, id: last.id }] : [...s.history, snap];
    return { history: history.slice(-300) };
  });
}

export function addSvg(svg: string): string {
  const id = uid();
  setState((s) => ({ svgs: { ...s.svgs, [id]: svg } }));
  return id;
}

/** P11 tool compose: branch_canvas from a selected moment. */
export function branchFrom(snapshotId: string) {
  const snap = state.history.find((h) => h.id === snapshotId);
  if (!snap) return;
  const id = Math.max(...state.branches.map((b) => b.id)) + 1;
  setState((s) => ({
    board: structuredClone(snap.board),
    branches: [...s.branches, { id, from: snapshotId }],
    currentBranch: id,
    selection: [], moment: null, guide: null,
  }));
  commit(`branch from "${snap.label}"`);
}

// ---------------- generative jobs ----------------

export interface Job {
  box: Rect; // where the output goes
  endpoint: 'generate' | 'modify';
  kind: GenerateKind | ModifyKind;
  request: AnyRequest;
  process: string;
  parents: string[];
  inputs: string[];
  replaceRect?: boolean; // fit output exactly into box (region/lens) instead of a square around its center
}

/** Run model jobs in parallel: placeholders appear immediately, each result is validated server-side and composed onto the canvas. */
export async function runJobs(jobs: Job[], label: string): Promise<string[]> {
  const ids = jobs.map(() => uid());
  const sketches: Sketch[] = jobs.map((j, k) => ({
    id: ids[k], ...j.box, svgId: null, versions: [], pending: true,
    provenance: { process: j.process, endpoint: j.endpoint, kind: j.kind, request: j.request, parents: j.parents, inputs: j.inputs, createdAt: Date.now() },
  }));
  updateBoard((b) => ({ ...b, sketches: [...b.sketches, ...sketches] }));
  await Promise.all(sketches.map((s) => runOne(s.id)));
  commit(label);
  return ids;
}

async function runOne(id: string, override?: { kind: ModifyKind; request: AnyRequest }) {
  const sk = state.board.sketches.find((s) => s.id === id);
  if (!sk) return;
  const p: Provenance = sk.provenance;
  try {
    const { svg } = override
      ? await api.sketch('modify', override.kind, override.request)
      : await api.sketch(p.endpoint, p.kind, p.request);
    const svgId = addSvg(svg);
    const [, , vw, vh] = viewBoxOf(svg);
    updateBoard((b) => ({
      ...b,
      sketches: b.sketches.map((s) => {
        if (s.id !== id) return s;
        const box = fitInto({ x: s.x, y: s.y, w: s.w, h: s.h }, vw / vh);
        const versions = s.svgId ? [...s.versions, s.svgId] : s.versions;
        const next: Sketch = { ...s, ...box, svgId, versions, pending: false, error: undefined, analysis: undefined };
        return next;
      }),
    }));
    const done = state.board.sketches.find((s) => s.id === id);
    if (done) setState((s) => ({ archive: { ...s.archive, [id]: done } }));
  } catch (e) {
    updateBoard((b) => ({ ...b, sketches: b.sketches.map((s) => (s.id === id ? { ...s, pending: false, error: (e as Error).message } : s)) }));
  }
}

/** Regenerate (~): re-run the same request; the previous SVG is kept in versions. */
export async function regenerate(id: string) {
  updateBoard((b) => ({ ...b, sketches: b.sketches.map((s) => (s.id === id ? { ...s, pending: true, error: undefined } : s)) }));
  await runOne(id);
  commit('regenerate');
}

/** P10 loop: model_1 modify of an edited generated sketch; result replaces it, earlier rounds kept in versions. */
export async function redrawSketch(id: string, request: AnyRequest) {
  updateBoard((b) => ({
    ...b,
    sketches: b.sketches.map((s) => (s.id === id
      ? { ...s, pending: true, error: undefined, provenance: { ...s.provenance, inputs: [...s.provenance.inputs.filter((i) => !i.startsWith('redrawn')), `redrawn with edits ×${s.versions.length + 1}`] } }
      : s)),
  }));
  await runOne(id, { kind: 'redraw', request });
  commit('redraw with edits');
}

export function revertVersion(id: string, svgId: string) {
  updateBoard((b) => ({
    ...b,
    sketches: b.sketches.map((s) => {
      if (s.id !== id || !s.svgId) return s;
      return { ...s, svgId, versions: [...s.versions.filter((v) => v !== svgId), s.svgId], analysis: undefined };
    }),
  }));
  commit('revert version');
}

export function sketchById(id: string): Sketch | undefined {
  return state.board.sketches.find((s) => s.id === id) ?? state.archive[id];
}
