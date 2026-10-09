import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type {
  AssessedInsight, ComputedInsight, Dataset, FunctionCall, HistoryEntry, HistoryKind, InsightTypeChoice,
  Selection, SelectionContext, SourceLocation, TextInsight, ViewSpec,
} from '../types';
import { makeHousingSample } from '../data/sample';
import { defaultViews } from '../data/load';
import { buildSystemSpec } from '../spec/systemSpec';
import { applySelection, computeSelectionContext } from '../tools/selectionContext';
import { executeFunctionCalls } from '../tools/analysis';
import { dataContext, historyContext } from '../tools/dataSummary';
import { highlightRows, validateSourceLocations } from '../tools/highlight';
import { post } from '../api';

export type Status = 'idle' | 'running' | 'done' | 'error';

/** One round of Process 2 (automatic insights for a selection). Earlier rounds are kept. */
export interface InsightRound {
  kind: 'insights';
  selection: Selection;
  stage: 'context' | 'select' | 'execute' | 'evaluate' | 'done' | 'error';
  selection_context?: SelectionContext;
  function_calls?: FunctionCall[];
  computed_insights?: ComputedInsight[];
  assessed_insights?: AssessedInsight[];
  error?: string;
}
/** One round of Process 3 (question-guided insights for a selection). */
export interface QuestionRound {
  kind: 'questions';
  selection: Selection;
  stage: 'context' | 'types' | 'propose' | 'choose' | 'answer' | 'done' | 'error';
  selection_context?: SelectionContext;
  insight_types?: InsightTypeChoice[];
  proposed_questions?: string[];
  chosen_question?: string;
  text_insights?: TextInsight[];
  error?: string;
}
export type Round = InsightRound | QuestionRound;

export interface QA {
  id: string;
  question: string;
  status: Status;
  answer?: string;
  source_locations?: SourceLocation[];
  error?: string;
}

const uid = () => Math.random().toString(36).slice(2, 9);

function snapshotViews(views: ViewSpec[]): HistoryEntry['snapshots'] {
  return views.flatMap((v) => {
    const el = document.querySelector(`svg[data-view-svg="${v.id}"]`);
    if (!el) return [];
    const clone = el.cloneNode(true) as SVGSVGElement;
    clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
    clone.querySelectorAll('.brush .handle, .brush .overlay').forEach((n) => n.remove());
    return [{ viewId: v.id, title: v.title, svg: clone.outerHTML }];
  });
}

function useStoreValue() {
  const [data, setData] = useState<Dataset>(() => makeHousingSample());
  const [views, setViews] = useState<ViewSpec[]>(() => defaultViews(makeHousingSample()));
  const [task, setTask] = useState<string>(() => localStorage.getItem('sysx.task') ?? 'Find out what drives housing prices and which neighborhoods are good value.');
  const [history, setHistory] = useState<HistoryEntry[]>([]);
  const [mode, setMode] = useState<Selection['mode']>('insights');
  const [selection, setSelection] = useState<Selection | null>(null);
  const [rounds, setRounds] = useState<Round[]>([]);
  const [qa, setQa] = useState<QA[]>([]);
  const [highlights, setHighlights] = useState<SourceLocation[]>([]);

  useEffect(() => localStorage.setItem('sysx.task', task), [task]);

  const system_spec = useMemo(() => buildSystemSpec(data, views), [data, views]);
  const selectedRows = useMemo(() => applySelection(data, selection), [data, selection]);
  const highlightedRows = useMemo(() => highlightRows(data, highlights), [data, highlights]);

  // refs, so async pipelines read current state
  const ref = useRef({ data, views, task, history, system_spec });
  ref.current = { data, views, task, history, system_spec };

  const log = useCallback((kind: HistoryKind, summary: string, details: unknown) => {
    // wait for the views to render the current state, then snapshot them as screenshots
    requestAnimationFrame(() => requestAnimationFrame(() => {
      const entry: HistoryEntry = { id: uid(), time: Date.now(), kind, summary, details, snapshots: snapshotViews(ref.current.views) };
      setHistory((h) => [...h, entry]);
    }));
  }, []);

  useEffect(() => { log('data', `Loaded dataset "${data.name}" (${data.rows.length} rows)`, { name: data.name }); }, [data, log]);

  const loadData = useCallback((d: Dataset) => {
    setSelection(null);
    setHighlights([]);
    setRounds([]);
    setData(d);
    setViews(defaultViews(d));
  }, []);

  const commitTask = useCallback((t: string) => log('task', `Task set: ${t}`, { task: t }), [log]);

  const modelContext = (selection_context: SelectionContext) => ({
    system_spec: ref.current.system_spec,
    task: ref.current.task,
    data: dataContext(ref.current.data, 400),
    history: historyContext(ref.current.history),
    selection_context,
  });

  const updateRound = (selId: string, patch: Partial<InsightRound> | Partial<QuestionRound>) =>
    setRounds((rs) => rs.map((r) => (r.selection.id === selId ? ({ ...r, ...patch } as Round) : r)));

  // ---------------- Process 2: selection -> assessed insights ----------------
  const runInsights = useCallback(async (sel: Selection) => {
    const round: InsightRound = { kind: 'insights', selection: sel, stage: 'context' };
    setRounds((rs) => [round, ...rs]);
    try {
      // [tool_1 execute] -> views_2 (via selectedRows) + selection_context
      const selection_context = computeSelectionContext(ref.current.data, sel);
      if (!selection_context.count) throw new Error('The selection contains no rows.');
      updateRound(sel.id, { selection_context, stage: 'select' });
      log('selection', `Selected ${selection_context.description} (${selection_context.count} rows) → insights`, { viewId: sel.viewId, selection: sel });
      const ctx = modelContext(selection_context);
      // [model select] -> function_calls
      const { function_calls } = await post<{ function_calls: FunctionCall[] }>('/api/insights/functions', ctx);
      updateRound(sel.id, { function_calls, stage: 'execute' });
      // [tool_2 execute] -> computed_insights
      const computed_insights = executeFunctionCalls(ref.current.data, sel, function_calls);
      updateRound(sel.id, { computed_insights, stage: 'evaluate' });
      // [model evaluate]~ -> assessed_insights
      const { assessed_insights } = await post<{ assessed_insights: AssessedInsight[] }>('/api/insights/evaluate', { ...ctx, computed_insights });
      // [tool_1 execute] -> commit: show, log, ready for the next selection
      updateRound(sel.id, { assessed_insights, stage: 'done' });
      log('insights', `${assessed_insights.length} insights for ${selection_context.description}; top: ${assessed_insights[0]?.statement ?? ''}`, { viewId: sel.viewId, selection_context: selection_context.description, assessed_insights: assessed_insights.map(({ statement, score, verdict, explanation }) => ({ statement, score, verdict, explanation })) });
    } catch (e) {
      updateRound(sel.id, { stage: 'error', error: (e as Error).message });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [log]);

  // ---------------- Process 3: selection -> questions -> text insights ----------------
  const runQuestions = useCallback(async (sel: Selection) => {
    const round: QuestionRound = { kind: 'questions', selection: sel, stage: 'context' };
    setRounds((rs) => [round, ...rs]);
    try {
      const selection_context = computeSelectionContext(ref.current.data, sel);
      if (!selection_context.count) throw new Error('The selection contains no rows.');
      updateRound(sel.id, { selection_context, stage: 'types' });
      log('selection', `Selected ${selection_context.description} (${selection_context.count} rows) → questions`, { viewId: sel.viewId, selection: sel });
      const ctx = modelContext(selection_context);
      // [model select] -> insight_types
      const { insight_types } = await post<{ insight_types: InsightTypeChoice[] }>('/api/questions/types', ctx);
      updateRound(sel.id, { insight_types, stage: 'propose' });
      // [model generate]~ -> proposed_questions
      const { proposed_questions } = await post<{ proposed_questions: string[] }>('/api/questions/propose', { ...ctx, insight_types });
      updateRound(sel.id, { proposed_questions, stage: 'choose' });
    } catch (e) {
      updateRound(sel.id, { stage: 'error', error: (e as Error).message });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [log]);

  const regenerateQuestions = useCallback(async (r: QuestionRound) => {
    if (!r.selection_context || !r.insight_types) return;
    updateRound(r.selection.id, { stage: 'propose', error: undefined });
    try {
      const { proposed_questions } = await post<{ proposed_questions: string[] }>('/api/questions/propose', { ...modelContext(r.selection_context), insight_types: r.insight_types });
      updateRound(r.selection.id, { proposed_questions, stage: 'choose' });
    } catch (e) {
      updateRound(r.selection.id, { stage: 'error', error: (e as Error).message });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** [human select] chosen_question, then [model generate]~ text_insights, then [tool_1 execute] commit */
  const chooseQuestion = useCallback(async (r: QuestionRound, chosen_question: string) => {
    if (!r.selection_context) return;
    updateRound(r.selection.id, { chosen_question, stage: 'answer', error: undefined });
    try {
      const { text_insights } = await post<{ text_insights: TextInsight[] }>('/api/questions/insights', { ...modelContext(r.selection_context), chosen_question });
      updateRound(r.selection.id, { text_insights, stage: 'done' });
      log('question-insights', `Q: ${chosen_question} → ${text_insights.map((t) => t.title).join('; ')}`, { viewId: r.selection.viewId, chosen_question, text_insights });
    } catch (e) {
      updateRound(r.selection.id, { stage: 'error', error: (e as Error).message });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [log]);

  const select = useCallback((sel: Omit<Selection, 'id' | 'mode'> | null) => {
    if (!sel) { setSelection(null); return; }
    const full: Selection = { ...sel, id: uid(), mode };
    setSelection(full);
    if (mode === 'insights') runInsights(full);
    else runQuestions(full);
  }, [mode, runInsights, runQuestions]);

  // ---------------- Process 4: question -> answer + source locations -> highlighted views ----------------
  const ask = useCallback(async (question: string) => {
    const item: QA = { id: uid(), question, status: 'running' };
    setQa((q) => [item, ...q]);
    const patch = (p: Partial<QA>) => setQa((qs) => qs.map((q) => (q.id === item.id ? { ...q, ...p } : q)));
    try {
      const out = await post<{ answer: string; source_locations: SourceLocation[] }>('/api/qa', {
        system_spec: ref.current.system_spec,
        data: dataContext(ref.current.data, 400),
        question,
      });
      // [tool_1 execute]: validate again on the client, then highlight
      const source_locations = validateSourceLocations(out.source_locations, ref.current.views, ref.current.data.columns);
      setHighlights(source_locations);
      patch({ status: 'done', answer: out.answer, source_locations });
      log('qa', `Asked: ${question} → ${out.answer.slice(0, 160)}`, { viewId: source_locations[0]?.viewId, question, answer: out.answer, source_locations });
    } catch (e) {
      patch({ status: 'error', error: (e as Error).message });
    }
  }, [log]);

  return {
    data, views, task, setTask, commitTask, history, setHistory, mode, setMode, selection, select, selectedRows,
    rounds, chooseQuestion, regenerateQuestions, qa, ask, highlights, setHighlights, highlightedRows,
    system_spec, loadData,
  };
}

export type Store = ReturnType<typeof useStoreValue>;
const Ctx = createContext<Store | null>(null);
export function StoreProvider({ children }: { children: ReactNode }) {
  const v = useStoreValue();
  return <Ctx.Provider value={v}>{children}</Ctx.Provider>;
}
export function useStore(): Store {
  const v = useContext(Ctx);
  if (!v) throw new Error('StoreProvider missing');
  return v;
}
