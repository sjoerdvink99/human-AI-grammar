import { useState } from 'react';
import { api } from './api';
import { TablesPanel, ExamplePanel } from './components/DataPanels';
import { TaskPanel } from './components/TaskPanel';
import { CodePanel } from './components/CodePanel';
import { LineagePanel } from './components/LineagePanel';
import { codeToExplanation, composeAnswers, extractLineage, extractOutputSpecs, selectTable } from './tools';
import type { Answer, CodeVersion, Evaluation, ExampleTable, Intermediate, Lineage, OutputSpec, Plan, Question, Table } from './types';

const msg = (e: unknown) => (e instanceof Error ? e.message : String(e));

export default function App() {
  // ---- representations (named after design identifiers) ----
  const [tables, setTables] = useState<Table[]>([]);                     // r1*
  const [exampleTables, setExampleTables] = useState<ExampleTable[]>([]); // r2*
  const [outputSpecs, setOutputSpecs] = useState<OutputSpec[]>([]);       // r3*
  const [task, setTask] = useState('');                                   // r4
  const [context, setContext] = useState('');                             // r5
  const [questions, setQuestions] = useState<Question[] | null>(null);    // r6*
  const [refinedTask, setRefinedTask] = useState<string | null>(null);    // r8
  const [plan, setPlan] = useState<Plan | null>(null);                    // r9
  const [versions, setVersions] = useState<CodeVersion[]>([]);            // r10 versions
  const [evaluation, setEvaluation] = useState<Evaluation | null>(null);  // r11
  const [evaluatedCode, setEvaluatedCode] = useState<string | null>(null);
  const [repairs, setRepairs] = useState(0);
  const [tracedCode, setTracedCode] = useState<string | null>(null);      // r14
  const [intermediates, setIntermediates] = useState<Intermediate[]>([]); // r15*
  const [lineage, setLineage] = useState<Lineage | null>(null);           // r16
  const [selectedNode, setSelectedNode] = useState<string | null>(null);  // r17
  const [ranCode, setRanCode] = useState<string | null>(null);
  const [runError, setRunError] = useState<string | null>(null);

  const [busy, setBusy] = useState<string | null>(null);
  const [taskError, setTaskError] = useState<string | null>(null);
  const [codeError, setCodeError] = useState<string | null>(null);
  const [runBusy, setRunBusy] = useState(false);
  const [runFail, setRunFail] = useState<string | null>(null);

  const code = versions.at(-1)?.code ?? null;                              // r10 (current)
  const explanation = code ? codeToExplanation(code) : '';                 // r12 = tool_3 translate(r10)
  const selectedTable = lineage && selectedNode ? selectTable(intermediates, lineage, selectedNode) : null; // r18 = tool_5 select
  const taskState = { tables, outputSpecs, task, context };
  const pushCode = (c: string, origin: string) => setVersions((v) => [...v, { code: c, origin, at: Date.now() }]);

  // P1 · tool_1 extract
  const onExtract = () => setOutputSpecs(extractOutputSpecs(exampleTables));

  // P2 · model_1 generate -> r6
  const onAsk = async () => {
    setBusy('questions'); setTaskError(null);
    try { setQuestions((await api.questions(taskState)).questions); }
    catch (e) { setTaskError(msg(e)); }
    finally { setBusy(null); }
  };
  // P2 · tool_1 compose: r5 + r7 -> r5 (loop back to the starting state)
  const onCompose = (answers: Answer[]) => { setContext(composeAnswers(context, answers)); setQuestions(null); };

  // P4 · model_2 modify / tool_2 evaluate loop (server loops until ok or max rounds)
  const runRepair = async (c: string, ev: Evaluation) => {
    setBusy('repair');
    const r = await api.repair({ tables, code: c, evaluation: ev });
    if (r.code !== c) pushCode(r.code, 'auto-repair');
    setRepairs((n) => n + r.repairs.length);
    setEvaluation(r.evaluation); setEvaluatedCode(r.code);
  };

  // P3 · model_1 generate -> model_2 decompose -> model_2 translate -> tool_2 evaluate (-> P4) -> tool_3 translate
  const onGenerate = async () => {
    setCodeError(null); setTaskError(null); setRepairs(0);
    try {
      setBusy('refine');
      const r8 = (await api.refine(taskState)).refinedTask; setRefinedTask(r8); setPlan(null);
      setBusy('plan');
      const r9 = (await api.plan({ tables, refinedTask: r8 })).plan; setPlan(r9);
      setBusy('code');
      const r10 = (await api.code({ tables, refinedTask: r8, plan: r9 })).code; pushCode(r10, 'generated');
      setBusy('evaluate');
      const r11 = (await api.evaluate({ tables, code: r10 })).evaluation; setEvaluation(r11); setEvaluatedCode(r10);
      if (!r11.ok) await runRepair(r10, r11);
    } catch (e) { setCodeError(msg(e)); }
    finally { setBusy(null); }
  };

  const onEvaluate = async () => {
    if (!code) return;
    setBusy('evaluate'); setCodeError(null);
    try { const r = (await api.evaluate({ tables, code })).evaluation; setEvaluation(r); setEvaluatedCode(code); }
    catch (e) { setCodeError(msg(e)); } finally { setBusy(null); }
  };
  const onRepair = async () => {
    if (!code || !evaluation) return;
    setCodeError(null);
    try { await runRepair(code, evaluation); } catch (e) { setCodeError(msg(e)); } finally { setBusy(null); }
  };

  // P5 · human modify r12 -> model_3 modify r10 -> tool_3 translate (explanation recomputed from code)
  const onApplyExplanation = async (edited: string) => {
    if (!code) return;
    setBusy('edit'); setCodeError(null);
    try { pushCode((await api.codeFromExplanation({ tables, code, explanation: edited })).code, 'steps edited'); }
    catch (e) { setCodeError(msg(e)); } finally { setBusy(null); }
  };
  // P6 · human specify r13 -> model_3 modify r10 -> tool_3 translate
  const onInstruction = async (instruction: string) => {
    if (!code) return;
    setBusy('edit'); setCodeError(null);
    try { pushCode((await api.edit({ tables, code, explanation, instruction })).code, `“${instruction.slice(0, 40)}”`); }
    catch (e) { setCodeError(msg(e)); } finally { setBusy(null); }
  };

  // P7 · model_2 translate -> tool_4 execute -> tool_5 extract
  const onRun = async () => {
    if (!code) return;
    setRunBusy(true); setRunFail(null);
    try {
      const r = await api.run({ tables, code });
      setTracedCode(r.tracedCode); setIntermediates(r.intermediates); setRunError(r.error); setRanCode(code);
      const g = extractLineage(r.intermediates); setLineage(g);
      const result = g.nodes.find((n) => n.label === 'result') ?? g.nodes.at(-1);
      setSelectedNode(result?.id ?? null);
    } catch (e) { setRunFail(msg(e)); } finally { setRunBusy(false); }
  };

  return (
    <div className="app">
      <header className="top">
        <h1>System X</h1>
        <span className="muted">describe a data transformation · clarify · get checked, explained, editable pandas code · inspect every intermediate table</span>
      </header>
      <main className="grid">
        <div className="col">
          <TablesPanel tables={tables} setTables={setTables} />
          <ExamplePanel tables={tables} examples={exampleTables} setExamples={setExampleTables} specs={outputSpecs} onExtract={onExtract} />
        </div>
        <div className="col">
          <TaskPanel task={task} setTask={setTask} context={context} setContext={setContext} questions={questions}
            busy={busy} error={taskError} onAsk={onAsk} onCompose={onCompose} onDismiss={() => setQuestions(null)}
            onGenerate={onGenerate} canRun={tables.length > 0 && task.trim().length > 0} />
        </div>
        <div className="col wide">
          <CodePanel refinedTask={refinedTask} plan={plan} code={code} versions={versions} evaluation={evaluation}
            evaluationStale={!!code && evaluatedCode !== code} repairs={repairs} explanation={explanation}
            busy={busy} error={codeError} onApplyExplanation={onApplyExplanation} onInstruction={onInstruction}
            onEvaluate={onEvaluate} onRepair={onRepair} onRevert={(v) => pushCode(v.code, 'revert')} />
        </div>
      </main>
      <div className="bottom">
        <LineagePanel canRun={!!code && !busy} busy={runBusy} error={runFail} runError={runError} stale={!!ranCode && ranCode !== code}
          tracedCode={tracedCode} lineage={lineage} selectedNode={selectedNode} selectedTable={selectedTable}
          onRun={onRun} onSelect={setSelectedNode} />
      </div>
    </div>
  );
}
