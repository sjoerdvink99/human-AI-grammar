/** Application state; field names follow the design identifiers (without version). */
import { Dataset, builtinDatasets } from './lib/datasets';
import { Graph } from './lib/graph';
import { TrainEvaluation, TrainedModel } from './lib/process1';
import { GenerationStats, Individual } from './lib/process2';
import { MatchTable } from './lib/process3';
import { Rect } from './lib/process4';
import { Criterion, GraphEvaluation } from './lib/process6';

export interface GraphVersion {
  label: string; // "r3_1", "r3_2", "r3_3"…
  graph: Graph;
}

export interface Landscape {
  /** r14 */
  graphs: Graph[];
  /** r15 */
  table: MatchTable;
  /** r16 */
  positions: [number, number][];
  /** r3_2 it was generated from */
  reference: Graph;
}

export interface AppState {
  /** r1 */
  datasets: Dataset[];
  /** r2 */
  dataset: Dataset | null;
  /** r3 versions; the last one is current */
  graphVersions: GraphVersion[];
  /** r4 */
  model: TrainedModel | null;
  /** r5 */
  trainEvaluation: TrainEvaluation | null;
  /** graph r4 was trained on (r3_2 as seen by process 2) */
  trainedGraph: Graph | null;
  /** r7 with r8 (fit) and r9 (agree) per individual */
  population: Individual[];
  /** loop history: one entry per round */
  history: GenerationStats[];
  evolving: boolean;
  landscape: Landscape | null;
  /** r18: index into landscape graphs */
  landscapePick: number | null;
  /** r20 */
  brush: Rect | null;
  /** r21 */
  brushed: number[];
  /** r22 */
  bred: Graph[];
  /** r24 */
  consensusCells: [number, number][];
  /** r25 */
  criterion: Criterion | null;
  /** r26 index into population + r27 */
  picked: { index: number; graph: Graph; evaluation: GraphEvaluation } | null;
  message: string | null;
}

export const initialState: AppState = {
  datasets: builtinDatasets,
  dataset: null,
  graphVersions: [],
  model: null,
  trainEvaluation: null,
  trainedGraph: null,
  population: [],
  history: [],
  evolving: false,
  landscape: null,
  landscapePick: null,
  brush: null,
  brushed: [],
  bred: [],
  consensusCells: [],
  criterion: null,
  picked: null,
  message: null,
};

export type Action =
  | { type: 'addDataset'; dataset: Dataset }
  | { type: 'selectDataset'; dataset: Dataset; initialGraph: Graph }
  | { type: 'editGraph'; graph: Graph }
  | { type: 'trained'; model: TrainedModel; evaluation: TrainEvaluation; graph: Graph }
  | { type: 'evolveStart' }
  | { type: 'evolveRound'; population: Individual[]; stats: GenerationStats }
  | { type: 'evolveEnd' }
  | { type: 'landscape'; landscape: Landscape }
  | { type: 'landscapePick'; index: number | null }
  | { type: 'brush'; rect: Rect | null; brushed: number[]; bred: Graph[] }
  | { type: 'toggleCell'; cell: [number, number] }
  | { type: 'clearCells' }
  | { type: 'newGraphVersion'; graph: Graph; message?: string }
  | { type: 'pick'; criterion: Criterion; picked: AppState['picked'] }
  | { type: 'message'; message: string | null };

export function currentGraph(s: AppState): Graph | null {
  return s.graphVersions[s.graphVersions.length - 1]?.graph ?? null;
}

export function reducer(s: AppState, a: Action): AppState {
  switch (a.type) {
    case 'addDataset':
      return { ...s, datasets: [...s.datasets, a.dataset] };
    case 'selectDataset':
      return {
        ...initialState,
        datasets: s.datasets,
        dataset: a.dataset,
        graphVersions: [{ label: 'r3_1', graph: a.initialGraph }],
      };
    case 'editGraph': {
      // human modify: r3_1 → r3_2 (subsequent edits keep updating the working version)
      const vs = [...s.graphVersions];
      const last = vs[vs.length - 1];
      if (last.label === 'r3_1' || (s.model && last.graph === s.trainedGraph)) vs.push({ label: `r3_${vs.length + 1}`, graph: a.graph });
      else vs[vs.length - 1] = { ...last, graph: a.graph };
      return { ...s, graphVersions: vs, message: null };
    }
    case 'trained':
      return { ...s, model: a.model, trainEvaluation: a.evaluation, trainedGraph: a.graph, population: [], history: [], landscape: null, landscapePick: null, brush: null, brushed: [], bred: [], picked: null, consensusCells: [] };
    case 'evolveStart':
      return { ...s, evolving: true, history: [], population: [], picked: null, consensusCells: [] };
    case 'evolveRound':
      return { ...s, population: a.population, history: [...s.history, a.stats] };
    case 'evolveEnd':
      return { ...s, evolving: false };
    case 'landscape':
      return { ...s, landscape: a.landscape, landscapePick: 0, brush: null, brushed: [], bred: [] };
    case 'landscapePick':
      return { ...s, landscapePick: a.index };
    case 'brush':
      return { ...s, brush: a.rect, brushed: a.brushed, bred: a.bred };
    case 'toggleCell': {
      const has = s.consensusCells.some(([i, j]) => i === a.cell[0] && j === a.cell[1]);
      return {
        ...s,
        consensusCells: has ? s.consensusCells.filter(([i, j]) => !(i === a.cell[0] && j === a.cell[1])) : [...s.consensusCells, a.cell],
      };
    }
    case 'clearCells':
      return { ...s, consensusCells: [] };
    case 'newGraphVersion':
      return {
        ...s,
        graphVersions: [...s.graphVersions, { label: `r3_${s.graphVersions.length + 1}`, graph: a.graph }],
        consensusCells: [],
        message: a.message ?? null,
      };
    case 'pick':
      return { ...s, criterion: a.criterion, picked: a.picked };
    case 'message':
      return { ...s, message: a.message };
  }
}
