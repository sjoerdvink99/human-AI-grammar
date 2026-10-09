// Application state. Each field is named after the design representation it holds.
import { create } from 'zustand';
import { DEFAULT_PARAMS, GRID } from '../shared/types.ts';
import type {
  ComparisonSet,
  JobCommand,
  JobRecord,
  JobState,
  Region,
  RunResult,
  RunTree,
  ScenarioSpec,
  SimParams,
  WorkflowGraph,
} from '../shared/types.ts';
import { generateTerrain } from '../shared/terrain.ts';
import {
  composeComparisonSet,
  composeRunTree,
  composeScenarioSpec,
  modifyRunTreeAddBranch,
  scenarioOfNode,
  translateSpecToWorkflow,
} from './tools/tool1.ts';
import { delegateJobs, executeJobCommand, fetchJobStates, fetchResult } from './api.ts';

export type EditorMode = { mode: 'new' } | { mode: 'branch'; baseScenarioId: string };
export type Tab = 'ensemble' | 'worldlines' | 'compare' | 'exceedance';
const TERMINAL = new Set(['done', 'cancelled', 'failed']);

interface State {
  terrain: number[]; // r1
  terrainName: string;
  params: SimParams; // r2 (and the editable copy of r4.params in branch mode)
  regions: Region[]; // r3*
  editor: EditorMode;
  workflows: Record<string, WorkflowGraph>; // r5 per scenario
  jobs: Record<string, JobRecord>; // r6*
  jobStates: Record<string, JobState>; // r17
  tree: RunTree; // r7
  pendingBranches: Record<string, { spec: ScenarioSpec; jobIds: string[] }>; // r4_2 + r6_2 awaiting r8_2
  results: Record<string, RunResult>; // r8*
  focusedNode: string | null; // r15 / r18
  checkedNodes: string[]; // r23*
  comparisonSets: ComparisonSet[]; // r24
  activeSetId: string | null;
  tab: Tab;
  error: string | null;
  lastCommand: { command: JobCommand; states: JobState[] } | null;

  set: (p: Partial<State>) => void;
  setParam: <K extends keyof SimParams>(k: K, v: SimParams[K]) => void;
  runScenario: () => Promise<void>;
  startBranch: (nodeId: string) => void;
  cancelBranch: () => void;
  sendCommand: (command: JobCommand) => Promise<void>;
  toggleChecked: (nodeId: string) => void;
  createComparisonSet: (name: string) => void;
  poll: () => Promise<void>;
}

const fetching = new Set<string>();

export const useStore = create<State>((set, get) => ({
  terrain: generateTerrain(GRID),
  terrainName: 'Procedural valley',
  params: DEFAULT_PARAMS,
  regions: [
    { id: 'src0', kind: 'source', x0: 1, y0: 26, x1: 5, y1: 32 },
    { id: 'bar0', kind: 'barrier', x0: 30, y0: 34, x1: 32, y1: 50 },
  ],
  editor: { mode: 'new' },
  workflows: {},
  jobs: {},
  jobStates: {},
  tree: { version: 0, scenarios: {}, roots: [], children: {} },
  pendingBranches: {},
  results: {},
  focusedNode: null,
  checkedNodes: [],
  comparisonSets: [],
  activeSetId: null,
  tab: 'ensemble',
  error: null,
  lastCommand: null,

  set: (p) => set(p),
  setParam: (k, v) => set((s) => ({ params: { ...s.params, [k]: v } })),

  // Process 1 (new scenario) and process 4 (branch): compose → translate → delegate (→ compose r7 | pending until r8_2).
  runScenario: async () => {
    const s = get();
    try {
      set({ error: null });
      const ed = s.editor;
      const base = ed.mode === 'branch' ? s.tree.scenarios[ed.baseScenarioId]?.spec : null;
      const n = Object.keys(s.tree.scenarios).length + Object.keys(s.pendingBranches).length + 1;
      const spec = composeScenarioSpec(s.params, s.regions, base ? base.heights : s.terrain, GRID, {
        name: base ? `${base.name} › branch ${(s.tree.children[base.id]?.length ?? 0) + 1}` : `Scenario ${n}`,
        parentId: base ? base.id : null,
        version: base ? base.version + 1 : 1,
      });
      if (!spec.regions.some((r) => r.kind === 'source') && spec.params.rainRate === 0)
        throw new Error('Add a water source region or set a rain rate — otherwise nothing floods.');
      const workflow = translateSpecToWorkflow(spec);
      const records = await delegateJobs(spec, workflow);
      const jobs = { ...get().jobs };
      records.forEach((r) => (jobs[r.jobId] = r));
      const jobStates = { ...get().jobStates };
      records.forEach((r) => (jobStates[r.jobId] = { jobId: r.jobId, scenarioId: r.scenarioId, member: r.member, status: 'queued', progress: 0 }));
      if (base) {
        set({
          workflows: { ...get().workflows, [spec.id]: workflow },
          jobs,
          jobStates,
          pendingBranches: { ...get().pendingBranches, [spec.id]: { spec, jobIds: records.map((r) => r.jobId) } },
          editor: { mode: 'new' },
          params: get().params,
        });
      } else {
        set({
          workflows: { ...get().workflows, [spec.id]: workflow },
          jobs,
          jobStates,
          tree: composeRunTree(get().tree, spec, records),
          focusedNode: spec.id,
        });
      }
    } catch (e) {
      set({ error: (e as Error).message });
    }
  },

  // Process 4: human select r18 then modify r4 (editor loads the node's scenario spec).
  startBranch: (nodeId) => {
    const s = get();
    const sid = scenarioOfNode(s.tree, nodeId);
    if (!sid) return;
    const spec = s.tree.scenarios[sid].spec;
    set({
      editor: { mode: 'branch', baseScenarioId: sid },
      params: { ...spec.params },
      regions: spec.regions.map((r) => ({ ...r })),
    });
  },
  cancelBranch: () => set({ editor: { mode: 'new' } }),

  // Process 3: r15 (focused node) + r16 command → tool_2 execute → r17.
  sendCommand: async (command) => {
    const s = get();
    const node = s.focusedNode;
    if (!node) return;
    let jobIds: string[] = [];
    if (s.tree.scenarios[node]) jobIds = s.tree.scenarios[node].runIds;
    else if (s.pendingBranches[node]) jobIds = s.pendingBranches[node].jobIds;
    else jobIds = [node];
    try {
      const states = await executeJobCommand(jobIds, command);
      const jobStates = { ...get().jobStates };
      states.forEach((st) => (jobStates[st.jobId] = st));
      set({ jobStates, lastCommand: { command, states } });
    } catch (e) {
      set({ error: (e as Error).message });
    }
  },

  toggleChecked: (nodeId) =>
    set((s) => ({
      checkedNodes: s.checkedNodes.includes(nodeId) ? s.checkedNodes.filter((x) => x !== nodeId) : [...s.checkedNodes, nodeId],
    })),

  // Process 6: r23* → tool_1 compose → r24.
  createComparisonSet: (name) => {
    const s = get();
    if (s.checkedNodes.length === 0) return;
    const cs = composeComparisonSet(s.tree, s.checkedNodes, name || `Set ${s.comparisonSets.length + 1}`);
    set({ comparisonSets: [...s.comparisonSets, cs], activeSetId: cs.id, checkedNodes: [], tab: 'compare' });
  },

  // Keeps r17 statuses and r8 results in sync with the scheduler; closes process 4 with tool_1 modify.
  poll: async () => {
    const states = await fetchJobStates();
    const jobStates: Record<string, JobState> = {};
    states.forEach((st) => (jobStates[st.jobId] = st));
    const results = { ...get().results };
    let changed = false;
    for (const st of states) {
      if (st.status !== 'done' && results[st.jobId]) {
        delete results[st.jobId]; // a rerun invalidates the earlier result
        changed = true;
      }
    }
    set({ jobStates: { ...get().jobStates, ...jobStates }, ...(changed ? { results } : {}) });
    const missing = states.filter((st) => st.status === 'done' && !get().results[st.jobId] && !fetching.has(st.jobId));
    await Promise.all(
      missing.map(async (st) => {
        fetching.add(st.jobId);
        try {
          const r = await fetchResult(st.jobId);
          set({ results: { ...get().results, [st.jobId]: r } });
        } finally {
          fetching.delete(st.jobId);
        }
      }),
    );
    // tool_1 modify: once every branch job has finished, attach the branch to the run tree (r7_1 → r7_2).
    const s = get();
    for (const [sid, pb] of Object.entries(s.pendingBranches)) {
      const all = pb.jobIds.every((id) => TERMINAL.has(s.jobStates[id]?.status ?? '') && (s.jobStates[id].status !== 'done' || s.results[id]));
      if (all) {
        const pending = { ...get().pendingBranches };
        delete pending[sid];
        set({
          tree: modifyRunTreeAddBranch(get().tree, pb.spec, pb.jobIds.map((id) => s.jobs[id])),
          pendingBranches: pending,
          focusedNode: sid,
        });
      }
    }
  },
}));
