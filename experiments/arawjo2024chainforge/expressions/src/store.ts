import { create } from 'zustand';
import {
  addEdge,
  applyEdgeChanges,
  applyNodeChanges,
  type Connection,
  type Edge,
  type EdgeChange,
  type Node,
  type NodeChange,
} from '@xyflow/react';
import type {
  EvalRule,
  FlowItem,
  GenerationSettings,
  GroundTruthRule,
  InspectionSettings,
  PlotSettings,
  PlotSnapshot,
  ResponseRecord,
  RunStatus,
  ScorerSettings,
  SelectedConfiguration,
  TableData,
} from './types';
import { fillInnerTemplates } from './engine/templates';
import { responsesAsItems } from './engine/combine';

export type NodeType =
  | 'textFields'
  | 'table'
  | 'prompt'
  | 'chatTurn'
  | 'simpleEval'
  | 'groundTruth'
  | 'codeEval'
  | 'llmScorer'
  | 'llmExtractor'
  | 'vis'
  | 'inspector';

export interface NodeDataMap {
  textFields: { values: string[] }; // input_values* / inner_templates*
  table: { table: TableData }; // benchmark_dataset
  prompt: { template: string; settings: GenerationSettings }; // prompt_template / outer_template / downstream_template + settings
  chatTurn: { template: string; settings: GenerationSettings; sameModel: boolean }; // followup_template + chat_settings
  simpleEval: { rule: EvalRule }; // evaluation_rule
  groundTruth: { rule: GroundTruthRule }; // ground_truth_rule
  codeEval: { code: string }; // evaluation_code
  llmScorer: { prompt: string; settings: ScorerSettings }; // scoring_prompt + scorer_settings
  llmExtractor: { prompt: string; settings: ScorerSettings }; // extraction_prompt + scorer_settings
  vis: { settings: PlotSettings; snapshots: PlotSnapshot[]; compareWith: string }; // *_plot settings and kept plots
  inspector: { settings: InspectionSettings }; // inspection_settings
}

export type AnyNode = Node<Record<string, unknown>, NodeType>;

export const RESPONSE_PRODUCERS: NodeType[] = ['prompt', 'chatTurn', 'simpleEval', 'groundTruth', 'codeEval', 'llmScorer', 'llmExtractor'];
export const EVALUATORS: NodeType[] = ['simpleEval', 'groundTruth', 'codeEval', 'llmScorer', 'llmExtractor'];

export const defaultGeneration = (): GenerationSettings => ({ models: ['haiku'], n: 1, systemPrompt: '' });

export const DEFAULT_DATA: { [K in NodeType]: () => NodeDataMap[K] } = {
  textFields: () => ({ values: [''] }),
  table: () => ({ table: { columns: ['question', 'answer'], rows: [['', '']] } }),
  prompt: () => ({ template: '', settings: defaultGeneration() }),
  chatTurn: () => ({ template: '', settings: defaultGeneration(), sameModel: true }),
  simpleEval: () => ({ rule: { operator: 'contains', value: '', caseSensitive: false } }),
  groundTruth: () => ({ rule: { column: 'answer', operator: 'contains', normalize: true } }),
  codeEval: () => ({
    code: `// response: { text, prompt, model, vars, metavars }\n// Return a number (or a boolean, counted as 1/0).\nfunction evaluate(response) {\n  return response.text.length;\n}\n`,
  }),
  llmScorer: () => ({
    prompt: 'Rate how helpful and correct the response is.',
    settings: { model: 'haiku', scaleMin: 1, scaleMax: 10 },
  }),
  llmExtractor: () => ({
    prompt: 'The final numeric answer given in the text.',
    settings: { model: 'haiku', scaleMin: 0, scaleMax: 0 },
  }),
  vis: () => ({ settings: { evaluator: '', groupBy: 'model', colorBy: '' }, snapshots: [], compareWith: '' }),
  inspector: () => ({ settings: { mode: 'grouped', groupBy: 'model', filter: '', showEvals: true } }),
};

export const NODE_TITLES: Record<NodeType, string> = {
  textFields: 'Text Fields',
  table: 'Tabular Data',
  prompt: 'Prompt',
  chatTurn: 'Chat Turn',
  simpleEval: 'Simple Evaluator',
  groundTruth: 'Ground Truth Match',
  codeEval: 'Code Evaluator',
  llmScorer: 'LLM Scorer',
  llmExtractor: 'LLM Value Extractor',
  vis: 'Plot',
  inspector: 'Response Inspector',
};

export interface Output {
  runId: string;
  responses: ResponseRecord[];
}

interface State {
  nodes: AnyNode[];
  edges: Edge[];
  outputs: Record<string, Output>;
  status: Record<string, RunStatus>;
  inspectorFor: string | null;
  selectedConfiguration: SelectedConfiguration | null;
  onNodesChange: (c: NodeChange<AnyNode>[]) => void;
  onEdgesChange: (c: EdgeChange[]) => void;
  onConnect: (c: Connection) => void;
  addNode: (type: NodeType, position?: { x: number; y: number }, data?: Record<string, unknown>) => string;
  updateData: <K extends NodeType>(id: string, patch: Partial<NodeDataMap[K]>) => void;
  setOutput: (id: string, responses: ResponseRecord[]) => void;
  setStatus: (id: string, s: RunStatus) => void;
  setInspector: (id: string | null) => void;
  setSelectedConfiguration: (c: SelectedConfiguration | null) => void;
  load: (flow: { nodes: AnyNode[]; edges: Edge[]; outputs?: Record<string, Output> }) => void;
}

let idCounter = 0;
const nodeId = (type: string) => `${type}-${Date.now().toString(36)}-${idCounter++}`;

/** Content key of a set of responses, used to tell runs apart (and keep plots of earlier runs). */
export function contentKey(responses: ResponseRecord[]): string {
  let h = 5381;
  const s = JSON.stringify(responses.map((r) => [r.prompt, r.model, r.text, Object.entries(r.evals).map(([k, e]) => [k, e.value])]));
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
  return (h >>> 0).toString(36);
}

export const useStore = create<State>((set, get) => ({
  nodes: [],
  edges: [],
  outputs: {},
  status: {},
  inspectorFor: null,
  selectedConfiguration: null,
  onNodesChange: (c) => set({ nodes: applyNodeChanges(c, get().nodes) }),
  onEdgesChange: (c) => set({ edges: applyEdgeChanges(c, get().edges) }),
  onConnect: (c) =>
    set({
      // one edge per target handle
      edges: addEdge({ ...c, animated: false }, get().edges.filter((e) => !(e.target === c.target && e.targetHandle === c.targetHandle))),
    }),
  addNode: (type, position, data) => {
    const id = nodeId(type);
    const n = get().nodes.length;
    set({
      nodes: [
        ...get().nodes,
        { id, type, position: position ?? { x: 80 + (n % 4) * 380, y: 80 + Math.floor(n / 4) * 360 }, data: { ...DEFAULT_DATA[type](), ...data } as Record<string, unknown> },
      ],
    });
    return id;
  },
  updateData: (id, patch) =>
    set({ nodes: get().nodes.map((n) => (n.id === id ? { ...n, data: { ...n.data, ...patch } } : n)) }),
  setOutput: (id, responses) => set({ outputs: { ...get().outputs, [id]: { runId: contentKey(responses), responses } } }),
  setStatus: (id, s) => set({ status: { ...get().status, [id]: s } }),
  setInspector: (id) => set({ inspectorFor: id }),
  setSelectedConfiguration: (c) => set({ selectedConfiguration: c }),
  load: (flow) => set({ nodes: flow.nodes, edges: flow.edges, outputs: flow.outputs ?? {}, status: {} }),
}));

// ---------- reading the graph (deterministic, used by nodes and the run engine) ----------

export function getNode(id: string): AnyNode | undefined {
  return useStore.getState().nodes.find((n) => n.id === id);
}

export function incoming(id: string): Edge[] {
  return useStore.getState().edges.filter((e) => e.target === id);
}

/** Items flowing out of a node's source handle into a template variable. */
export function itemsFrom(sourceId: string, handle: string | null | undefined): FlowItem[] {
  const node = getNode(sourceId);
  if (!node) return [];
  if (node.type === 'textFields') {
    const values = ((node.data as NodeDataMap['textFields']).values ?? []).filter((v) => v.trim() !== '');
    return fillInnerTemplates(values, varInputs(sourceId));
  }
  if (node.type === 'table') {
    const { table } = node.data as NodeDataMap['table'];
    const col = (handle ?? '').replace(/^col:/, '');
    const ci = table.columns.indexOf(col);
    if (ci < 0) return [];
    return table.rows
      .map((row, index) => ({ row, index }))
      .filter(({ row }) => row.some((c) => c.trim() !== ''))
      .map(({ row, index }) => ({
        text: row[ci] ?? '',
        vars: {},
        metavars: Object.fromEntries(table.columns.map((c, i) => [c, row[i] ?? ''])),
        row: { table: sourceId, index },
      }));
  }
  return responsesAsItems(useStore.getState().outputs[sourceId]?.responses ?? []);
}

/** inputs by variable name for a node with `var:<name>` target handles */
export function varInputs(id: string): Record<string, FlowItem[]> {
  const out: Record<string, FlowItem[]> = {};
  for (const e of incoming(id)) {
    if (!e.targetHandle?.startsWith('var:')) continue;
    out[e.targetHandle.slice(4)] = itemsFrom(e.source, e.sourceHandle);
  }
  return out;
}

/** responses arriving on a node's `responses` handle */
export function responsesInto(id: string): ResponseRecord[] {
  const e = incoming(id).find((e) => e.targetHandle === 'responses');
  return e ? useStore.getState().outputs[e.source]?.responses ?? [] : [];
}

export function upstreamResponseSource(id: string): string | undefined {
  return incoming(id).find((e) => e.targetHandle === 'responses')?.source;
}
