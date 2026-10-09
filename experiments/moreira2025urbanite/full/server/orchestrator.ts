// tool_1: dataflow orchestration and provenance service (deterministic code).
import fs from 'node:fs';
import path from 'node:path';
import {
  TASK_SCHEMA_REQUIRED,
  type CandidateFlow,
  type CandidateNode,
  type Dataflow,
  type FlowEdge,
  type FlowNode,
  type History,
  type InspectionFocus,
  type Param,
  type SchemaCheck,
  type Snapshot,
  type TableData,
  type Task,
  type TaskSchema,
} from '../src/types';
import { addEdge, layoutDataflow, nextNodeId } from '../src/graph';
export { addEdge, createsCycle, executionPlan, layoutDataflow, nextNodeId, topologicalOrder } from '../src/graph';

// ---------------------------------------------------------------- P1 tool_1 evaluate

/** P1 [tool_1 evaluate] task_schema → schema_check */
export function evaluateTaskSchema(schema: TaskSchema, availableDatasets: string[]): SchemaCheck {
  const missing: string[] = [];
  for (const key of TASK_SCHEMA_REQUIRED) {
    const v = schema[key];
    if (Array.isArray(v) ? v.filter((x) => String(x).trim()).length === 0 : !String(v ?? '').trim()) missing.push(key);
  }
  const problems: string[] = [];
  if (availableDatasets.length && schema.datasets?.length) {
    const known = availableDatasets.map(tokens);
    for (const d of schema.datasets) {
      const t = tokens(d);
      if (!known.some((k) => k.some((w) => t.includes(w)))) problems.push(`dataset "${d}" does not match any available dataset`);
    }
  }
  return { status: missing.length ? 'incomplete' : 'valid', missing, problems };
}

const STOP = new Set(['data', 'dataset', 'csv', 'json', 'the', 'of', 'and', 'nyc', 'sample']);
function tokens(s: string): string[] {
  return s
    .toLowerCase()
    .replace(/\.(csv|json)$/, '')
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length > 2 && !STOP.has(w))
    .map((w) => w.replace(/s$/, ''));
}

// ---------------------------------------------------------------- P1 tool_1 compose

/** P1 [tool_1 compose] candidate_flow + accepted_nodes → dataflow (+ subtasks on nodes) */
export function composeDataflow(candidate: CandidateFlow, acceptedKeys: string[], base?: Dataflow): Dataflow {
  const accepted = new Set(acceptedKeys);
  const flow: Dataflow = base ? structuredClone(base) : { nodes: [], edges: [] };
  const idFor = new Map<string, string>();
  for (const c of candidate.nodes) {
    if (!accepted.has(c.key)) continue;
    const id = nextNodeId(flow);
    idFor.set(c.key, id);
    flow.nodes.push({ id, type: c.type, label: c.label, subtask: c.subtask, logic: '', position: { x: 0, y: 0 } });
  }
  // Connect accepted nodes; when an intermediate node was rejected, connect to its nearest accepted ancestors.
  const parents = (key: string) => candidate.edges.filter((e) => e.to === key).map((e) => e.from);
  const acceptedAncestors = (key: string, seen = new Set<string>()): string[] =>
    parents(key).flatMap((p) => {
      if (seen.has(p)) return [];
      seen.add(p);
      return accepted.has(p) ? [p] : acceptedAncestors(p, seen);
    });
  for (const [key, id] of idFor) {
    for (const a of new Set(acceptedAncestors(key))) addEdge(flow, idFor.get(a)!, id);
  }
  return layoutDataflow(flow);
}

// ---------------------------------------------------------------- P4 tool_1 compose

/** P4 [tool_1 compose] dataflow_1 + selected_node → dataflow_2 */
export function addSuggestedNode(flow: Dataflow, selected: CandidateNode): { dataflow: Dataflow; nodeId: string } {
  const next = structuredClone(flow);
  const id = nextNodeId(next);
  const sources = selected.connect_from.map((s) => next.nodes.find((n) => n.id === s)).filter(Boolean) as FlowNode[];
  const x = sources.length ? Math.max(...sources.map((s) => s.position.x)) + 300 : 40;
  const ySame = next.nodes.filter((n) => Math.abs(n.position.x - x) < 150).map((n) => n.position.y);
  const y = sources.length ? Math.max(sources[0].position.y, ySame.length ? Math.max(...ySame) + 190 : 0) : (ySame.length ? Math.max(...ySame) + 190 : 40);
  next.nodes.push({ id, type: selected.type, label: selected.label, subtask: selected.subtask, logic: '', position: { x, y } });
  for (const s of sources) addEdge(next, s.id, id);
  return { dataflow: next, nodeId: id };
}

// ---------------------------------------------------------------- P9 tool_1 extract / modify

const PARAM_RE = /^(\s*)([A-Za-z_]\w*)\s*=\s*(.+?)\s*#\s*@param\b\s*(.*)$/;

/** P9 [tool_1 extract] node_logic → parameter* */
export function extractParameters(logic: string): Param[] {
  const params: Param[] = [];
  logic.split('\n').forEach((line, i) => {
    const m = line.match(PARAM_RE);
    if (!m) return;
    const [, , name, rawValue, rawMeta] = m;
    let meta: Record<string, any> = {};
    try {
      if (rawMeta.trim()) meta = JSON.parse(rawMeta.trim());
    } catch {
      /* ignore malformed annotation metadata */
    }
    const v = rawValue.trim();
    let param: Param;
    if (/^(True|False)$/.test(v)) param = { name, line: i, kind: 'boolean', value: v === 'True' };
    else if (/^-?\d+(\.\d+)?([eE]-?\d+)?$/.test(v)) {
      const num = Number(v);
      param = {
        name,
        line: i,
        kind: 'number',
        value: num,
        min: typeof meta.min === 'number' ? meta.min : undefined,
        max: typeof meta.max === 'number' ? meta.max : undefined,
        step: typeof meta.step === 'number' ? meta.step : /\./.test(v) ? 0.1 : 1,
      };
    } else if (/^(['"]).*\1$/.test(v)) {
      param = { name, line: i, kind: 'string', value: v.slice(1, -1), options: Array.isArray(meta.options) ? meta.options.map(String) : undefined };
    } else return; // expressions are not adjustable
    if (typeof meta.label === 'string') param.label = meta.label;
    params.push(param);
  });
  return params;
}

/** P9 [tool_1 modify] node_logic_3 + parameter_2 → node_logic_4 (only the annotated value changes) */
export function applyParameter(logic: string, name: string, value: number | string | boolean): string {
  const lines = logic.split('\n');
  const i = lines.findIndex((l) => l.match(PARAM_RE)?.[2] === name);
  if (i < 0) throw new Error(`parameter ${name} not found`);
  const m = lines[i].match(PARAM_RE)!;
  const [, ws, , , meta] = m;
  const lit = typeof value === 'boolean' ? (value ? 'True' : 'False') : typeof value === 'number' ? String(value) : JSON.stringify(value);
  lines[i] = `${ws}${name} = ${lit}  # @param${meta ? ' ' + meta : ''}`;
  return lines.join('\n');
}

// ---------------------------------------------------------------- P10 tool_1 translate

/** P10 [tool_1 translate] output_data + inspection_focus → output_view (a standard Vega-Lite chart) */
export function translateOutputView(table: TableData, focus: InspectionFocus): Record<string, unknown> {
  const values = table.rows;
  const base = { $schema: 'https://vega.github.io/schema/vega-lite/v5.json', width: 'container', height: 220, data: { values } };
  const lat = table.columns.find((c) => /^(lat|latitude)$/i.test(c));
  const lon = table.columns.find((c) => /^(lon|lng|long|longitude)$/i.test(c));
  if (focus.view === 'map' && lat && lon) {
    const color = focus.column && focus.column !== lat && focus.column !== lon ? focus.column : undefined;
    return {
      ...base,
      title: `Spatial preview${color ? ` colored by ${color}` : ''}`,
      mark: { type: 'circle', size: 12, opacity: 0.7 },
      encoding: {
        longitude: { field: lon, type: 'quantitative' },
        latitude: { field: lat, type: 'quantitative' },
        ...(color ? { color: { field: color, type: isNumeric(table, color) ? 'quantitative' : 'nominal' } } : {}),
        tooltip: table.columns.slice(0, 6).map((c) => ({ field: c })),
      },
      projection: { type: 'mercator' },
    };
  }
  const col = focus.column;
  if (focus.view === 'timeline') {
    return {
      ...base,
      title: `${col} over rows`,
      transform: [{ window: [{ op: 'row_number', as: '_row' }] }],
      mark: 'line',
      encoding: { x: { field: '_row', type: 'quantitative', title: 'row' }, y: { field: col, type: 'quantitative' } },
    };
  }
  if (isNumeric(table, col)) {
    return {
      ...base,
      title: `Distribution of ${col}`,
      mark: 'bar',
      encoding: { x: { field: col, type: 'quantitative', bin: { maxbins: 30 } }, y: { aggregate: 'count', type: 'quantitative' } },
    };
  }
  return {
    ...base,
    title: `Top values of ${col}`,
    transform: [
      { aggregate: [{ op: 'count', as: 'count' }], groupby: [col] },
      { window: [{ op: 'rank', as: 'rank' }], sort: [{ field: 'count', order: 'descending' }] },
      { filter: 'datum.rank <= 20' },
    ],
    mark: 'bar',
    encoding: { y: { field: col, type: 'nominal', sort: '-x' }, x: { field: 'count', type: 'quantitative' } },
  };
}

export function isNumeric(table: TableData, col: string): boolean {
  const t = table.dtypes[col] ?? '';
  return /int|float|number/.test(t);
}

// ---------------------------------------------------------------- P12 provenance

const HISTORY_FILE = path.resolve('data/history.json');

export function loadHistory(): History {
  try {
    return JSON.parse(fs.readFileSync(HISTORY_FILE, 'utf8'));
  } catch {
    return { snapshots: [], currentId: null };
  }
}

function saveHistory(h: History) {
  fs.mkdirSync(path.dirname(HISTORY_FILE), { recursive: true });
  fs.writeFileSync(HISTORY_FILE, JSON.stringify(h));
}

/** P12 [tool_1 extract] dataflow → snapshot (with the triggering action) */
export function extractSnapshot(dataflow: Dataflow, task: Task, action: string, parentId: string | null): Snapshot {
  return {
    id: `s${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
    parentId,
    action,
    time: new Date().toISOString(),
    task: structuredClone(task),
    dataflow: structuredClone(dataflow),
  };
}

/** P12 [tool_1 compose] snapshot → history (new child of the current version; branches after a restore) */
export function composeHistory(history: History, snapshot: Snapshot): History {
  return { snapshots: [...history.snapshots, snapshot], currentId: snapshot.id };
}

/** Convenience used by the API: extract + compose + persist. */
export function recordSnapshot(dataflow: Dataflow, task: Task, action: string): History {
  const h = loadHistory();
  const next = composeHistory(h, extractSnapshot(dataflow, task, action, h.currentId));
  saveHistory(next);
  return next;
}

/** P12 [tool_1 select] history + selected_revision → dataflow_3 */
export function restoreRevision(id: string): { history: History; snapshot: Snapshot } {
  const h = loadHistory();
  const snapshot = h.snapshots.find((s) => s.id === id);
  if (!snapshot) throw new Error(`unknown revision ${id}`);
  const next = { ...h, currentId: id };
  saveHistory(next);
  return { history: next, snapshot: structuredClone(snapshot) };
}

export function resetHistory(): History {
  const h = { snapshots: [], currentId: null };
  saveHistory(h);
  return h;
}

export type { FlowEdge };
