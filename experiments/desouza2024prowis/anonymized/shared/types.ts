// Typed representations of the design. Names follow the design identifiers (rN) without version.

export const GRID = 64; // terrain / simulation grid resolution (N × N)

/** r2 params — instruction record specified by the human. */
export interface SimParams {
  steps: number; // simulated time steps
  saveEvery: number; // keep a depth frame every k steps
  inflowRate: number; // water added per source cell per step (m)
  rainRate: number; // uniform rain per cell per step (m)
  infiltration: number; // loss per cell per step (m)
  flowRate: number; // 0..0.25, fraction of surface difference exchanged per step
  relief: number; // terrain height scale (m) applied to the 0..1 height map
  barrierHeight: number; // height added inside barrier regions (m)
  floodThreshold: number; // depth above which a cell counts as flooded (m)
  members: number; // ensemble size
  uncertainty: number; // relative std-dev applied to inflow and rain per member
  pacingMs: number; // artificial compute cost per step so jobs can be observed / controlled
}

export const DEFAULT_PARAMS: SimParams = {
  steps: 120,
  saveEvery: 3,
  inflowRate: 0.06,
  rainRate: 0.001,
  infiltration: 0.0005,
  flowRate: 0.2,
  relief: 4,
  barrierHeight: 2,
  floodThreshold: 0.05,
  members: 8,
  uncertainty: 0.25,
  pacingMs: 15,
};

export type RegionKind = 'source' | 'barrier';

/** r3 regions — one spatial selection on the terrain image (grid coordinates, inclusive-exclusive). */
export interface Region {
  id: string;
  kind: RegionKind;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** r4 scenarioSpec — composed instruction record. */
export interface ScenarioSpec {
  id: string;
  name: string;
  parentId: string | null; // node in the run tree this scenario branches from (process 4)
  version: number; // 1 for r4_1, 2 for r4_2 ...
  N: number;
  heights: number[]; // N*N, 0..1
  params: SimParams;
  regions: Region[];
}

/** r5 workflow — artifact graph. */
export interface WorkflowNode {
  id: string;
  label: string;
  kind: 'prepare' | 'sample' | 'member' | 'collect';
  member?: number;
}
export interface WorkflowGraph {
  scenarioId: string;
  nodes: WorkflowNode[];
  edges: [string, string][];
}

/** Per-member parameters actually used by a job. */
export interface MemberParams extends SimParams {
  seed: number;
}

/** r6 jobs — instruction records created by tool_2 delegate. */
export interface JobRecord {
  jobId: string;
  scenarioId: string;
  member: number;
  params: MemberParams;
}

/** r17 jobStatus — categorical. */
export type JobStatus = 'queued' | 'running' | 'paused' | 'done' | 'cancelled' | 'failed';
export interface JobState {
  jobId: string;
  scenarioId: string;
  member: number;
  status: JobStatus;
  progress: number; // 0..1
  error?: string;
}

/** r16 jobCommand — categorical. */
export type JobCommand = 'pause' | 'resume' | 'cancel' | 'rerun';
export const JOB_COMMANDS: JobCommand[] = ['pause', 'resume', 'cancel', 'rerun'];

/** r8 results — numeric artifact for one run (as transported; frames are base64 Float32). */
export interface RunResultWire {
  jobId: string;
  scenarioId: string;
  member: number;
  N: number;
  saveEvery: number;
  area: number[]; // flooded fraction per step
  volume: number[]; // total water volume per step
  maxDepth: number[]; // max depth per step
  frames: string; // base64 Float32Array of frames × N*N
  frameCount: number;
}

export interface RunResult extends Omit<RunResultWire, 'frames'> {
  frames: Float32Array;
}

/** r7 runTree — artifact graph. Scenario nodes contain member run nodes. */
export interface ScenarioNode {
  id: string; // = scenario id
  type: 'scenario';
  parentId: string | null;
  spec: ScenarioSpec;
  runIds: string[];
  createdAt: number;
}
export interface RunTree {
  version: number; // r7_1, r7_2, ...
  scenarios: Record<string, ScenarioNode>;
  roots: string[];
  children: Record<string, string[]>;
}

/** r24 comparisonSet — artifact record. */
export interface ComparisonSet {
  id: string;
  name: string;
  scenarioIds: string[];
  runIds: string[];
}

export type Metric = 'area' | 'volume' | 'maxDepth';
export const METRICS: Metric[] = ['area', 'volume', 'maxDepth'];
export const METRIC_LABEL: Record<Metric, string> = {
  area: 'Flooded area (fraction)',
  volume: 'Water volume (m³·cell)',
  maxDepth: 'Max depth (m)',
};
