// Application state and the actions that implement each process of the design.
// Identifiers follow the design (task, task_schema, schema_check, candidate_flow, dataflow, …).
import { useCallback, useEffect, useRef, useState } from 'react';
import { get, post } from './api';
import { addEdge, nextNodeId } from './graph';
import { templateLogic } from './templates';
import type {
  CandidateFlow,
  CandidateNode,
  ChatMessage,
  Dataflow,
  Dataset,
  ExecutionResult,
  FlowNode,
  History,
  NodeType,
  SchemaCheck,
  Task,
  TaskSchema,
} from './types';

const STORAGE_KEY = 'system-x-workspace-v1';

interface Persisted {
  chat: ChatMessage[];
  task: Task;
  taskSchema: TaskSchema | null;
  schemaCheck: SchemaCheck | null;
  dataflow: Dataflow;
  warnings: string[];
}

const EMPTY: Persisted = {
  chat: [
    {
      role: 'assistant',
      kind: 'info',
      text: 'Describe an urban analysis goal and I will help turn it into a task and a dataflow. Or start from data: add a data-loading node from the Datasets panel and build the flow by hand.',
    },
  ],
  task: { text: '', origin: 'none', version: 0 },
  taskSchema: null,
  schemaCheck: null,
  dataflow: { nodes: [], edges: [] },
  warnings: [],
};

function loadPersisted(): Persisted {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) return { ...EMPTY, ...JSON.parse(raw) };
  } catch {
    /* ignore */
  }
  return EMPTY;
}

export type Busy = Record<string, string>;

export function useWorkspace() {
  const initial = useRef(loadPersisted()).current;
  const [chat, setChat] = useState<ChatMessage[]>(initial.chat);
  const [task, setTask] = useState<Task>(initial.task);
  const [taskSchema, setTaskSchema] = useState<TaskSchema | null>(initial.taskSchema);
  const [schemaCheck, setSchemaCheck] = useState<SchemaCheck | null>(initial.schemaCheck);
  const [candidateFlow, setCandidateFlow] = useState<CandidateFlow | null>(null);
  const [dataflow, setDataflowState] = useState<Dataflow>(initial.dataflow);
  const [results, setResults] = useState<Record<string, ExecutionResult>>({});
  const [running, setRunning] = useState<Record<string, boolean>>({});
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [history, setHistory] = useState<History>({ snapshots: [], currentId: null });
  const [warnings, setWarnings] = useState<string[]>(initial.warnings);
  const [candidateSubtasks, setCandidateSubtasks] = useState<Record<string, string> | null>(null);
  const [datasets, setDatasets] = useState<Dataset[]>([]);
  const [busy, setBusy] = useState<Busy>({});
  const [errors, setErrors] = useState<string[]>([]);

  // latest values for async callbacks
  const flowRef = useRef(dataflow);
  flowRef.current = dataflow;
  const taskRef = useRef(task);
  taskRef.current = task;

  const setDataflow = useCallback((f: Dataflow) => {
    flowRef.current = f;
    setDataflowState(f);
  }, []);
  const setTaskBoth = useCallback((t: Task) => {
    taskRef.current = t;
    setTask(t);
  }, []);

  useEffect(() => {
    const p: Persisted = { chat, task, taskSchema, schemaCheck, dataflow, warnings };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(p));
  }, [chat, task, taskSchema, schemaCheck, dataflow, warnings]);

  useEffect(() => {
    get<Dataset[]>('/api/datasets').then(setDatasets).catch((e) => reportError(e));
    get<History>('/api/history').then(setHistory).catch((e) => reportError(e));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function reportError(e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    setErrors((xs) => [...xs.slice(-3), msg]);
  }
  const dismissError = (i: number) => setErrors((xs) => xs.filter((_, j) => j !== i));

  async function withBusy<T>(key: string, label: string, fn: () => Promise<T>): Promise<T | undefined> {
    setBusy((b) => ({ ...b, [key]: label }));
    try {
      return await fn();
    } catch (e) {
      reportError(e);
      return undefined;
    } finally {
      setBusy((b) => {
        const { [key]: _drop, ...rest } = b;
        return rest;
      });
    }
  }

  const say = (m: ChatMessage) => setChat((c) => [...c, m]);

  // ------------------------------------------------------------ Process 12 (snapshot on every commit)
  const snapshot = useCallback(async (action: string, flow: Dataflow = flowRef.current, t: Task = taskRef.current) => {
    try {
      setHistory(await post<History>('/api/history/snapshot', { dataflow: flow, task: t, action }));
    } catch (e) {
      reportError(e);
    }
  }, []);

  const updateNode = useCallback(
    (id: string, patch: Partial<FlowNode>) => {
      const f = flowRef.current;
      const next = { ...f, nodes: f.nodes.map((n) => (n.id === id ? { ...n, ...patch } : n)) };
      setDataflow(next);
      return next;
    },
    [setDataflow],
  );

  // ------------------------------------------------------------ Process 1
  /** goal_1 → [model expand] → task_1 → [model translate] → task_schema_1 → [tool_1 evaluate] → schema_check_1 → [model decompose] → candidate_flow_1 */
  async function sendGoal(text: string) {
    const turns = [...chat.filter((m) => m.role === 'user').map((m) => m.text), text];
    say({ role: 'user', text });
    const goal = turns.map((t, i) => `${i + 1}. ${t}`).join('\n');
    await withBusy('p1', 'Formulating the task…', async () => {
      const ex = await post<{ task: string; needs_clarification: boolean; questions: string[]; reply: string }>('/api/p1/expand', { goal });
      const t: Task = { text: ex.task, origin: 'model', version: taskRef.current.version + 1 };
      setTaskBoth(t);
      say({ role: 'assistant', kind: 'task', text: `${ex.reply}\n\nTask:\n${ex.task}` });
      if (ex.needs_clarification && ex.questions.length) {
        say({ role: 'assistant', kind: 'clarify', text: ex.questions.map((q) => `• ${q}`).join('\n') });
        return;
      }
      await continueFromTask(t.text);
    });
  }

  async function continueFromTask(taskText: string) {
    await withBusy('p1', 'Structuring and validating the task…', async () => {
      const schema = await post<TaskSchema>('/api/p1/translate', { task: taskText });
      setTaskSchema(schema);
      const check = await post<SchemaCheck>('/api/p1/evaluate', { schema });
      setSchemaCheck(check);
      say({ role: 'assistant', kind: 'schema', text: JSON.stringify({ schema, check }) });
      if (check.status !== 'valid') {
        say({
          role: 'assistant',
          kind: 'clarify',
          text: `The task is missing: ${check.missing.join(', ')}. Could you tell me more about ${check.missing.map((m) => m.replace('_', ' ')).join(' and ')}?`,
        });
        return;
      }
      setBusy((b) => ({ ...b, p1: 'Proposing a dataflow…' }));
      const flow = await post<CandidateFlow>('/api/p1/decompose', { task: taskText, schema });
      setCandidateFlow(flow);
      say({ role: 'assistant', kind: 'flow', text: `I proposed ${flow.nodes.length} nodes. Review them on the canvas and accept the ones you want.` });
    });
  }

  /** Clarification can be skipped: continue the pipeline from the current task as-is. */
  const proceedAnyway = () => taskRef.current.text && continueFromTaskForce(taskRef.current.text);
  async function continueFromTaskForce(taskText: string) {
    await withBusy('p1', 'Proposing a dataflow…', async () => {
      const schema = taskSchema ?? (await post<TaskSchema>('/api/p1/translate', { task: taskText }));
      setTaskSchema(schema);
      const flow = await post<CandidateFlow>('/api/p1/decompose', { task: taskText, schema });
      setCandidateFlow(flow);
      say({ role: 'assistant', kind: 'flow', text: `I proposed ${flow.nodes.length} nodes. Review them on the canvas and accept the ones you want.` });
    });
  }

  /** accepted_nodes_1 → [tool_1 compose] → dataflow_1 */
  async function acceptCandidateFlow(accepted: string[]) {
    if (!candidateFlow) return;
    await withBusy('p1', 'Building the dataflow…', async () => {
      const res = await post<{ dataflow: Dataflow; history: History }>('/api/p1/compose', { candidate: candidateFlow, accepted, task: taskRef.current });
      setDataflow(res.dataflow);
      setHistory(res.history);
      setResults({});
      setCandidateFlow(null);
      say({ role: 'assistant', kind: 'info', text: `Dataflow created with ${res.dataflow.nodes.length} nodes. Select a node to generate its implementation.` });
    });
  }

  // ------------------------------------------------------------ Process 2 (manual authoring)
  /** human compose: add a node by hand */
  function addManualNode(type: NodeType, dataset?: string) {
    const f = flowRef.current;
    const id = nextNodeId(f);
    const sel = f.nodes.find((n) => n.id === selectedNodeId);
    const position = sel ? { x: sel.position.x + 300, y: sel.position.y } : { x: 40 + (f.nodes.length % 4) * 60, y: 40 + f.nodes.length * 40 };
    const node: FlowNode = {
      id,
      type,
      label: dataset ? `Load ${dataset}` : `New ${type.replace('_', ' ')}`,
      subtask: '',
      logic: templateLogic(type, dataset),
      position,
    };
    const next = { ...f, nodes: [...f.nodes, node] };
    if (sel && type !== 'data_loading') addEdge(next, sel.id, id);
    setDataflow(next);
    setSelectedNodeId(id);
    snapshot(`Added node ${id} (${type})`, next);
  }

  function connect(source: string, target: string) {
    const f = structuredClone(flowRef.current);
    const before = f.edges.length;
    addEdge(f, source, target);
    if (f.edges.length === before) return reportError(new Error('That connection would create a cycle or already exists.'));
    setDataflow(f);
    snapshot(`Connected ${source} → ${target}`, f);
  }

  function removeEdges(ids: string[]) {
    const f = flowRef.current;
    const next = { ...f, edges: f.edges.filter((e) => !ids.includes(e.id)) };
    setDataflow(next);
    snapshot(`Removed ${ids.length} connection(s)`, next);
  }

  function removeNodes(ids: string[]) {
    const f = flowRef.current;
    const next = { nodes: f.nodes.filter((n) => !ids.includes(n.id)), edges: f.edges.filter((e) => !ids.includes(e.source) && !ids.includes(e.target)) };
    setDataflow(next);
    if (selectedNodeId && ids.includes(selectedNodeId)) setSelectedNodeId(null);
    snapshot(`Deleted node(s) ${ids.join(', ')}`, next);
  }

  function moveNode(id: string, position: { x: number; y: number }) {
    updateNode(id, { position });
  }

  async function uploadDataset(file: File) {
    await withBusy('upload', `Uploading ${file.name}…`, async () => {
      const content = await file.text();
      const res = await post<{ name: string; datasets: Dataset[] }>('/api/datasets/upload', { name: file.name, content });
      setDatasets(res.datasets);
      // starting from uploaded data: place a loading node for it (process 2, human compose)
      addManualNode('data_loading', res.name);
    });
  }

  /**
   * After execution in a flow without a user/model-authored task (manual start):
   * [model translate] manual_node_logic + processed_data → manual_subtasks, then
   * [model compose] → manual_task.
   */
  async function inferFromExecution(flow: Dataflow, executed: Record<string, ExecutionResult>) {
    if (taskRef.current.origin === 'user' || taskRef.current.origin === 'model') return;
    const ids = Object.keys(executed).filter((id) => executed[id].ok && !flow.nodes.find((n) => n.id === id)?.subtask.trim());
    if (!ids.length) return;
    await withBusy('p2', 'Describing executed nodes…', async () => {
      const subtasks = await post<Record<string, string>>('/api/p2/infer-subtasks', { dataflow: flow, nodeIds: ids });
      let next = flowRef.current;
      for (const [id, s] of Object.entries(subtasks)) {
        const cur = next.nodes.find((n) => n.id === id);
        if (cur && !cur.subtask.trim()) next = { ...next, nodes: next.nodes.map((n) => (n.id === id ? { ...n, subtask: s } : n)) };
      }
      setDataflow(next);
      setBusy((b) => ({ ...b, p2: 'Synthesizing the overall task…' }));
      const { task: text } = await post<{ task: string }>('/api/p2/synthesize-task', { dataflow: next });
      const t: Task = { text, origin: 'inferred', version: taskRef.current.version + 1 };
      setTaskBoth(t);
      snapshot('Inferred subtasks and task from code', next, t);
    });
  }

  // ------------------------------------------------------------ Process 10 (and 2) — execution
  async function runNode(nodeId: string) {
    const flow = flowRef.current;
    setRunning((r) => ({ ...r, [nodeId]: true }));
    try {
      const res = await post<Record<string, ExecutionResult>>('/api/execute', { dataflow: flow, nodeId });
      setResults((r) => ({ ...r, ...res }));
      inferFromExecution(flow, res);
      return res;
    } catch (e) {
      reportError(e);
    } finally {
      setRunning((r) => ({ ...r, [nodeId]: false }));
    }
  }

  async function runAll() {
    const flow = flowRef.current;
    const sinks = flow.nodes.filter((n) => !flow.edges.some((e) => e.source === n.id));
    for (const s of sinks) await runNode(s.id);
  }

  // ------------------------------------------------------------ Process 3
  /** [human select] node → [model generate] node_logic */
  async function generateLogic(nodeId: string) {
    await withBusy(`logic:${nodeId}`, 'Generating implementation…', async () => {
      // make sure upstream outputs are known so the model sees real columns
      const ups = flowRef.current.edges.filter((e) => e.target === nodeId).map((e) => e.source);
      for (const u of ups) if (!results[u]?.ok && flowRef.current.nodes.find((n) => n.id === u)?.logic.trim()) await runNode(u);
      const { logic } = await post<{ logic: string }>('/api/p3/generate', { dataflow: flowRef.current, nodeId });
      const next = updateNode(nodeId, { logic });
      snapshot(`Generated implementation of ${nodeId}`, next);
    });
  }

  // ------------------------------------------------------------ Process 4
  const [candidateNodes, setCandidateNodes] = useState<CandidateNode[] | null>(null);
  /** suggestion_request → [model generate] → candidate_nodes */
  async function suggest(request: string) {
    await withBusy('p4', 'Thinking about what to add next…', async () => {
      setCandidateNodes(await post<CandidateNode[]>('/api/p4/suggest', { dataflow: flowRef.current, request }));
    });
  }
  /** selected_node → [tool_1 compose] → dataflow_2 */
  async function addSuggestion(c: CandidateNode) {
    await withBusy('p4', 'Adding node…', async () => {
      const res = await post<{ dataflow: Dataflow; nodeId: string; history: History }>('/api/p4/add', { dataflow: flowRef.current, candidate: c, task: taskRef.current });
      setDataflow(res.dataflow);
      setHistory(res.history);
      setSelectedNodeId(res.nodeId);
      setCandidateNodes(null);
    });
  }

  // ------------------------------------------------------------ Process 5
  /** [human modify] task_1 → task_2 → [model decompose] → candidate_subtasks */
  async function saveTask(text: string) {
    const t: Task = { text, origin: 'user', version: taskRef.current.version + 1 };
    setTaskBoth(t);
    snapshot('Edited the overall task', flowRef.current, t);
    if (!flowRef.current.nodes.length) return;
    await withBusy('p5', 'Reconsidering node subtasks for the new task…', async () => {
      setCandidateSubtasks(await post<Record<string, string>>('/api/p5/revise-subtasks', { dataflow: flowRef.current, task: text }));
    });
  }
  function applyCandidateSubtasks(ids: string[]) {
    if (!candidateSubtasks) return;
    let next = flowRef.current;
    for (const id of ids) next = { ...next, nodes: next.nodes.map((n) => (n.id === id ? { ...n, subtask: candidateSubtasks[id] } : n)) };
    setDataflow(next);
    const rest = Object.fromEntries(Object.entries(candidateSubtasks).filter(([id]) => !ids.includes(id)));
    setCandidateSubtasks(Object.keys(rest).length ? rest : null);
    snapshot(`Applied revised subtasks (${ids.join(', ')})`, next);
  }

  // ------------------------------------------------------------ Process 6 (+ 7)
  /** [human modify] subtasks_1 → subtasks_2 → [model compose] → task_3 (+ coherence warnings) */
  async function saveSubtask(nodeId: string, subtask: string, alsoUpdateCode: boolean) {
    const next = updateNode(nodeId, { subtask });
    snapshot(`Edited subtask of ${nodeId}`, next);
    const jobs: Promise<unknown>[] = [
      withBusy('p6', 'Synchronizing the overall task…', async () => {
        const res = await post<{ task: string; warnings: string[] }>('/api/p6/sync-task', { task: taskRef.current.text, dataflow: flowRef.current });
        const t: Task = { text: res.task, origin: taskRef.current.origin === 'none' ? 'inferred' : taskRef.current.origin, version: taskRef.current.version + 1 };
        setTaskBoth(t);
        setWarnings(res.warnings);
      }),
    ];
    if (alsoUpdateCode) jobs.push(reviseLogic(nodeId));
    await Promise.all(jobs);
  }

  /** P7: subtask_2 + node_logic_1 → [model modify] → node_logic_2 */
  async function reviseLogic(nodeId: string) {
    await withBusy(`logic:${nodeId}`, 'Updating code from subtask…', async () => {
      const node = flowRef.current.nodes.find((n) => n.id === nodeId)!;
      const { logic } = node.logic.trim()
        ? await post<{ logic: string }>('/api/p7/revise-logic', { node })
        : await post<{ logic: string }>('/api/p3/generate', { dataflow: flowRef.current, nodeId });
      const next = updateNode(nodeId, { logic });
      snapshot(`Updated code of ${nodeId} from its subtask`, next);
    });
  }

  // ------------------------------------------------------------ Process 8
  /** [human modify] node_logic_2 → node_logic_3 → [model translate] → subtask_3 */
  async function saveLogic(nodeId: string, logic: string) {
    const prev = flowRef.current.nodes.find((n) => n.id === nodeId)!;
    if (prev.logic === logic) return;
    const next = updateNode(nodeId, { logic });
    snapshot(`Edited code of ${nodeId}`, next);
    // In a manual start without a subtask yet, process 2 infers the subtask after execution instead.
    const manualStart = !prev.subtask.trim() && (taskRef.current.origin === 'none' || taskRef.current.origin === 'inferred');
    if (!manualStart) await syncSubtask(nodeId, prev.logic, 'code edit');
  }

  async function syncSubtask(nodeId: string, previousLogic: string, reason: 'code edit' | 'parameter change') {
    await withBusy(`subtask:${nodeId}`, 'Updating the subtask from the code…', async () => {
      const node = flowRef.current.nodes.find((n) => n.id === nodeId)!;
      const { subtask } = await post<{ subtask: string }>('/api/p8/sync-subtask', { node, previousLogic, reason });
      updateNode(nodeId, { subtask });
    });
  }

  // ------------------------------------------------------------ Process 9
  /** parameter_2 → [tool_1 modify] → node_logic_4 → [model translate] → subtask_4 */
  async function applyParam(nodeId: string, name: string, value: number | string | boolean) {
    const node = flowRef.current.nodes.find((n) => n.id === nodeId)!;
    try {
      const { logic } = await post<{ logic: string }>('/api/p9/apply', { logic: node.logic, name, value });
      const next = updateNode(nodeId, { logic });
      snapshot(`Set ${name} = ${JSON.stringify(value)} on ${nodeId}`, next);
      const hadRun = !!results[nodeId];
      await Promise.all([syncSubtask(nodeId, node.logic, 'parameter change'), hadRun ? runNode(nodeId) : Promise.resolve()]);
    } catch (e) {
      reportError(e);
    }
  }

  // ------------------------------------------------------------ Process 11
  const [explanations, setExplanations] = useState<{ nodeId: string | null; request: string; text: string }[]>([]);
  async function askExplanation(nodeId: string | null, request: string) {
    await withBusy('p11', 'Writing an explanation…', async () => {
      const err = nodeId ? results[nodeId]?.error : undefined;
      const { explanation } = await post<{ explanation: string }>('/api/p11/explain', { dataflow: flowRef.current, nodeId, request, lastError: err });
      setExplanations((xs) => [...xs, { nodeId, request, text: explanation }]);
    });
  }

  // ------------------------------------------------------------ Process 12
  /** history_1 + selected_revision_1 → [tool_1 select] → dataflow_3 */
  async function restore(id: string) {
    await withBusy('p12', 'Restoring…', async () => {
      const res = await post<{ history: History; snapshot: { dataflow: Dataflow; task: Task } }>('/api/history/restore', { id });
      setHistory(res.history);
      setDataflow(res.snapshot.dataflow);
      setTaskBoth(res.snapshot.task);
      setResults({});
      setCandidateSubtasks(null);
      setWarnings([]);
      if (selectedNodeId && !res.snapshot.dataflow.nodes.some((n) => n.id === selectedNodeId)) setSelectedNodeId(null);
    });
  }

  async function resetWorkspace() {
    if (!confirm('Clear the dataflow, task, chat and provenance history?')) return;
    localStorage.removeItem(STORAGE_KEY);
    setChat(EMPTY.chat);
    setTaskBoth(EMPTY.task);
    setTaskSchema(null);
    setSchemaCheck(null);
    setCandidateFlow(null);
    setDataflow(EMPTY.dataflow);
    setResults({});
    setWarnings([]);
    setCandidateSubtasks(null);
    setCandidateNodes(null);
    setExplanations([]);
    setSelectedNodeId(null);
    setHistory(await post<History>('/api/history/reset'));
  }

  return {
    chat, task, taskSchema, schemaCheck, candidateFlow, dataflow, results, running, selectedNodeId, history, warnings,
    candidateSubtasks, candidateNodes, datasets, busy, errors, explanations,
    setSelectedNodeId, setCandidateFlow, setWarnings, setCandidateNodes, setCandidateSubtasks, dismissError, updateNode,
    sendGoal, proceedAnyway, acceptCandidateFlow,
    addManualNode, connect, removeEdges, removeNodes, moveNode, uploadDataset,
    runNode, runAll, generateLogic, suggest, addSuggestion,
    saveTask, applyCandidateSubtasks, saveSubtask, reviseLogic, saveLogic, applyParam,
    askExplanation, restore, resetWorkspace, snapshot,
  };
}

export type Workspace = ReturnType<typeof useWorkspace>;
