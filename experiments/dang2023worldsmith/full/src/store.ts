import { create } from 'zustand';
import { loadProject, requestModel, saveProject } from './api';
import { blendMask, composeWorldSvg, inputsKey, uid } from './tools';
import type {
  Candidate, GenInputs, HistoryNode, ModelOp, ModelResponse, Placement, Project, Rect, RegionSpec, Stroke, Svg, Tile, WorldRound,
} from './types';
import { TILE_SIZE, WORLD_H, WORLD_W } from './types';
void TILE_SIZE; void WORLD_W;

export type EditorMode = 'text' | 'sketch' | 'regions' | 'asset' | 'blend';
export const REGION_COLORS = ['#e6194b', '#3cb44b', '#4363d8', '#f58231', '#911eb4', '#42d4f4', '#f032e6'];

export interface EditorState {
  mode: EditorMode;
  sketch: Stroke[];
  sketchOverTile: boolean;
  regions: RegionSpec[];
  activeRegionId?: string;
  assetPrompt: string;
  placement?: Placement;
  border: Stroke[];
  blendPrompt: string;
  /** scene_prompt of the node restored from history (scene_prompt_1 for P6) */
  restoredPrompt?: string;
}

const newRegion = (i: number): RegionSpec => ({ id: uid('r'), description: '', color: REGION_COLORS[i % REGION_COLORS.length], strokes: [] });

const emptyEditor = (): EditorState => {
  const r = newRegion(0);
  return { mode: 'text', sketch: [], sketchOverTile: true, regions: [r], activeRegionId: r.id, assetPrompt: '', border: [], blendPrompt: '' };
};

const newTile = (n: number): Tile => ({ id: uid('t'), name: `Tile ${n}`, scenePrompt: '', history: [] });

const emptyProject = (): Project => {
  const t = newTile(1);
  return { tiles: [t], assets: [], world: { layout: {}, blendPrompt: '', rounds: [] }, selectedTileId: t.id };
};

interface Store {
  loaded: boolean;
  project: Project;
  editor: EditorState;
  view: 'tile' | 'world';
  candidateCount: number;
  // basic
  init(): Promise<void>;
  setView(v: 'tile' | 'world'): void;
  setCandidateCount(n: number): void;
  patchEditor(p: Partial<EditorState>): void;
  addTile(): void;
  selectTile(id: string): void;
  renameTile(id: string, name: string): void;
  setScenePrompt(id: string, prompt: string): void;
  // generation + history (P1–P8)
  runGeneration(tileId: string, inputs: GenInputs, op: ModelOp, post?: (r: ModelResponse) => Svg): Promise<void>;
  chooseCandidate(tileId: string, nodeId: string, candidateId: string): void;
  restoreNode(tileId: string, nodeId: string): void;
  startAssetBranch(tileId: string): void;
  removeAsset(id: string): void;
  // world (P9–P10)
  toggleInWorld(tileId: string): void;
  setLayoutRect(tileId: string, r: Rect): void;
  setWorldBlendPrompt(p: string): void;
  blendWorld(): Promise<void>;
  selectRound(id: string): void;
  restoreRoundLayout(id: string): void;
}

const mapTile = (p: Project, id: string, f: (t: Tile) => Tile): Project => ({ ...p, tiles: p.tiles.map((t) => (t.id === id ? f(t) : t)) });
const mapNode = (t: Tile, id: string, f: (n: HistoryNode) => HistoryNode): Tile => ({ ...t, history: t.history.map((n) => (n.id === id ? f(n) : n)) });

export const useStore = create<Store>((set, get) => ({
  loaded: false,
  project: emptyProject(),
  editor: emptyEditor(),
  view: 'tile',
  candidateCount: 3,

  async init() {
    const p = await loadProject().catch(() => null);
    if (p && p.tiles?.length) {
      // generations interrupted by a reload cannot resume
      const fix = (c: Candidate): Candidate => (c.status === 'pending' ? { ...c, status: 'error', error: 'interrupted' } : c);
      p.tiles = p.tiles.map((t) => ({ ...t, history: t.history.map((n) => ({ ...n, candidates: n.candidates.map(fix) })) }));
      p.world.rounds = p.world.rounds.map((r) => (r.status === 'pending' ? { ...r, status: 'error', error: 'interrupted' } : r));
      set({ project: p });
    }
    set({ loaded: true });
    let timer: ReturnType<typeof setTimeout> | undefined;
    useStore.subscribe((s, prev) => {
      if (s.project === prev.project) return;
      clearTimeout(timer);
      timer = setTimeout(() => saveProject(get().project), 600);
    });
  },
  setView: (view) => set({ view }),
  setCandidateCount: (candidateCount) => set({ candidateCount }),
  patchEditor: (p) => set((s) => ({ editor: { ...s.editor, ...p } })),
  addTile() {
    const t = newTile(get().project.tiles.length + 1);
    set((s) => ({ project: { ...s.project, tiles: [...s.project.tiles, t], selectedTileId: t.id }, editor: emptyEditor(), view: 'tile' }));
  },
  selectTile(id) {
    set((s) => ({ project: { ...s.project, selectedTileId: id }, editor: emptyEditor(), view: 'tile' }));
  },
  renameTile: (id, name) => set((s) => ({ project: mapTile(s.project, id, (t) => ({ ...t, name })) })),
  setScenePrompt: (id, scenePrompt) => set((s) => ({ project: mapTile(s.project, id, (t) => ({ ...t, scenePrompt })) })),

  async runGeneration(tileId, inputs, op, post) {
    const n = get().candidateCount;
    const cands: Candidate[] = Array.from({ length: n }, () => ({ id: uid('c'), status: 'pending' }));
    // P5 [tool compose] / P6–P7 [tool expand]: record the request in the history tree.
    // Unchanged inputs regenerate into the same node; changed inputs branch from the selected node.
    let nodeId = '';
    set((s) => ({
      project: mapTile(s.project, tileId, (t) => {
        const sel = t.history.find((h) => h.id === t.selectedNodeId);
        if (sel && inputsKey(sel.inputs) === inputsKey(inputs)) {
          nodeId = sel.id;
          return mapNode(t, sel.id, (h) => ({ ...h, candidates: [...h.candidates, ...cands] }));
        }
        const node: HistoryNode = { id: uid('h'), parentId: sel?.id ?? null, createdAt: Date.now(), inputs, candidates: cands };
        nodeId = node.id;
        return { ...t, history: [...t.history, node], selectedNodeId: node.id };
      }),
    }));
    const update = (cid: string, c: Partial<Candidate>) =>
      set((s) => ({ project: mapTile(s.project, tileId, (t) => mapNode(t, nodeId, (h) => ({ ...h, candidates: h.candidates.map((x) => (x.id === cid ? { ...x, ...c } : x)) }))) }));
    await Promise.all(
      cands.map(async (c, i) => {
        try {
          const res = await requestModel({ ...op, variation: i, of: n });
          update(c.id, { status: 'ok', svg: post ? post(res) : res.svg });
        } catch (e) {
          update(c.id, { status: 'error', error: (e as Error).message });
        }
      }),
    );
  },

  chooseCandidate(tileId, nodeId, candidateId) {
    const tile = get().project.tiles.find((t) => t.id === tileId);
    const node = tile?.history.find((h) => h.id === nodeId);
    const cand = node?.candidates.find((c) => c.id === candidateId);
    if (!tile || !node || !cand?.svg) return;
    const svg = cand.svg;
    set((s) => {
      let project = mapTile(s.project, tileId, (t) => mapNode(t, nodeId, (h) => ({ ...h, chosenId: candidateId })));
      if (node.inputs.kind === 'asset') {
        // P7 [human select] → asset: added to the reusable asset library
        const exists = project.assets.some((a) => a.svg === svg);
        if (!exists)
          project = { ...project, assets: [...project.assets, { id: uid('a'), name: node.inputs.prompt.slice(0, 40) || 'Asset', prompt: node.inputs.prompt, svg, tileId, nodeId }] };
      } else {
        // tile_image_n: the chosen candidate becomes the tile's current image
        project = mapTile(project, tileId, (t) => ({ ...t, image: svg, selectedNodeId: nodeId }));
      }
      return { project };
    });
    if (node.inputs.kind !== 'asset') get().patchEditor({ sketch: [], border: [], placement: undefined });
  },

  // P6 [tool extract]: restore a node's image and inputs to the editor
  restoreNode(tileId, nodeId) {
    const tile = get().project.tiles.find((t) => t.id === tileId);
    const node = tile?.history.find((h) => h.id === nodeId);
    if (!tile || !node) return;
    const i = node.inputs;
    const chosen = node.candidates.find((c) => c.id === node.chosenId)?.svg ?? node.candidates.find((c) => c.svg)?.svg;
    const base = emptyEditor();
    const modeOf: Record<GenInputs['kind'], EditorMode> = {
      text: 'text', branch: 'text', sketch: 'sketch', 'sketch-refine': 'sketch', regions: 'regions', asset: 'asset', 'asset-blend': 'blend',
    };
    if (i.kind === 'asset') {
      set((s) => ({
        project: mapTile(s.project, tileId, (t) => ({ ...t, selectedNodeId: nodeId })),
        editor: { ...base, mode: 'asset', assetPrompt: i.prompt },
      }));
      return;
    }
    const scenePrompt = i.scenePrompt ?? i.prompt;
    set((s) => ({
      project: mapTile(s.project, tileId, (t) => ({ ...t, selectedNodeId: nodeId, scenePrompt, image: chosen ?? i.baseImage ?? t.image })),
      editor: {
        ...base,
        mode: modeOf[i.kind],
        restoredPrompt: scenePrompt,
        regions: i.regions?.length ? i.regions : base.regions,
        activeRegionId: i.regions?.[0]?.id ?? base.activeRegionId,
        blendPrompt: i.kind === 'asset-blend' ? i.prompt : '',
        placement: undefined,
      },
    }));
  },

  // P7 [human select] on a node → new branch with a cleared canvas for an asset
  startAssetBranch(tileId) {
    set((s) => ({ editor: { ...emptyEditor(), mode: 'asset' }, project: { ...s.project, selectedTileId: tileId } }));
  },
  removeAsset: (id) => set((s) => ({ project: { ...s.project, assets: s.project.assets.filter((a) => a.id !== id) } })),

  // ---- world ----
  toggleInWorld(tileId) {
    set((s) => {
      const layout = { ...s.project.world.layout };
      if (layout[tileId]) delete layout[tileId];
      else {
        const k = Object.keys(layout).length;
        const size = 360;
        layout[tileId] = { x: 60 + (k % 4) * (size + 30), y: 60 + (Math.floor(k / 4) % 2) * (size + 30), w: size, h: size };
      }
      return { project: { ...s.project, world: { ...s.project.world, layout } } };
    });
  },
  setLayoutRect: (tileId, r) =>
    set((s) => ({ project: { ...s.project, world: { ...s.project.world, layout: { ...s.project.world.layout, [tileId]: r } } } })),
  setWorldBlendPrompt: (blendPrompt) => set((s) => ({ project: { ...s.project, world: { ...s.project.world, blendPrompt } } })),

  // P9/P10: [tool translate] blend_mask → [model compose]~ world_image (every round is kept)
  async blendWorld() {
    const { project } = get();
    const w = project.world;
    const placed = project.tiles.filter((t) => w.layout[t.id] && t.image);
    if (!placed.length) return;
    const layout: Record<string, Rect> = {};
    const tileImages: Record<string, Svg> = {};
    for (const t of placed) { layout[t.id] = w.layout[t.id]; tileImages[t.id] = t.image!; }
    const mask = blendMask(layout);
    const round: WorldRound = { id: uid('w'), createdAt: Date.now(), layout, blendPrompt: w.blendPrompt, tileImages, mask, status: 'pending' };
    const setRound = (p: Partial<WorldRound>) =>
      set((s) => ({ project: { ...s.project, world: { ...s.project.world, rounds: s.project.world.rounds.map((r) => (r.id === round.id ? { ...r, ...p } : r)) } } }));
    set((s) => ({ project: { ...s.project, world: { ...s.project.world, rounds: [...s.project.world.rounds, round], selectedRoundId: round.id } } }));
    try {
      const res = await requestModel({
        op: 'compose-world',
        tiles: placed.map((t) => ({ name: t.name, scenePrompt: t.scenePrompt, rect: layout[t.id], svg: t.image! })),
        blendMask: mask,
        blendPrompt: w.blendPrompt,
        variation: 0,
        of: 1,
      });
      const image = composeWorldSvg(res.svg, placed.map((t) => ({ svg: t.image!, rect: layout[t.id] })));
      setRound({ status: 'ok', image });
    } catch (e) {
      setRound({ status: 'error', error: (e as Error).message });
    }
  },
  selectRound: (id) => set((s) => ({ project: { ...s.project, world: { ...s.project.world, selectedRoundId: id } } })),
  restoreRoundLayout(id) {
    const r = get().project.world.rounds.find((x) => x.id === id);
    if (r) set((s) => ({ project: { ...s.project, world: { ...s.project.world, layout: { ...r.layout }, blendPrompt: r.blendPrompt, selectedRoundId: id } } }));
  },
}));

export { TILE_SIZE, WORLD_W, WORLD_H };
