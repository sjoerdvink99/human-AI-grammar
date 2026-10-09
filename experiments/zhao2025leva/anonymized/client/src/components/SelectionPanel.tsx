// Process 2 (auto-insights) and Process 3 (question suggestions). Both start when the human selects data (r9)
// on the dashboard. tool_1 cross-filters it to r7_2 and summarises it as r10. Each round ends with tool_1 returning
// the dashboard to r7_1, and finished rounds stay in the log so they can be compared.
import { useMemo, useState } from "react";
import type {
  AnalysisRequest, AnalysisResult, ChartSpec, DashboardSpec, DataProfile, DataSelection, FocusItem,
  InsightEvaluation, Row, SelectionSummary,
} from "../../../shared/types";
import { rowInSelection } from "../../../shared/tools";
import { toVegaLite } from "../../../shared/vegalite";
import { post } from "../api";
import { VegaChart } from "./VegaChart";
import { ErrorBox, Loading } from "./Status";

type AnswerChart = ChartSpec & { scope: "selection" | "all" };
interface Base { id: number; r9: DataSelection; r10: SelectionSummary; status: string; error?: string; done: boolean }
interface InsightRound extends Base { kind: "insights"; r11?: AnalysisRequest[]; r12?: AnalysisResult[]; r13?: InsightEvaluation[] }
interface QuestionRound extends Base { kind: "questions"; r14?: FocusItem[]; r15?: string[]; r16?: string; r17?: AnswerChart[] }
type Round = InsightRound | QuestionRound;

interface Props {
  r1: DataProfile; r5: string; r6: Row[]; r8: DashboardSpec;
  r9: DataSelection | null; r10: SelectionSummary | null;
  onLoopBack: () => void;
}

let nextId = 1;

export function SelectionPanel({ r1, r5, r6, r8, r9, r10, onLoopBack }: Props) {
  const [rounds, setRounds] = useState<Round[]>([]);
  const update = (id: number, patch: Partial<Round>) =>
    setRounds((rs) => rs.map((r) => (r.id === id ? ({ ...r, ...patch } as Round) : r)));

  const context = (round: Base) => ({
    r1, r5, r8, r10: round.r10,
    r6sample: r6.filter((row) => rowInSelection(row, round.r9, r1)).slice(0, 40),
  });

  // ---------------- Process 2 ----------------
  const runInsights = async (round: InsightRound) => {
    const ctx = context(round);
    try {
      let r11 = round.r11;
      if (!r11) {
        update(round.id, { status: "Model is choosing analyses (r11)…", error: undefined });
        r11 = (await post<{ r11: AnalysisRequest[] }>("/api/p2/select-analyses", ctx)).r11;
        update(round.id, { r11 });
      }
      update(round.id, { status: "Running analyses (tool_2 → r12)…", error: undefined });
      const r12 = (await post<{ r12: AnalysisResult[] }>("/api/p2/run-analyses", { r1, r6, r9: round.r9, r11 })).r12;
      update(round.id, { r12, status: "Model is evaluating results (r13)…" });
      const r13 = (await post<{ r13: InsightEvaluation[] }>("/api/p2/evaluate", { ...ctx, r12 })).r13;
      update(round.id, { r13, status: "Done", done: true });
      onLoopBack(); // tool_1 execute → r7_1
    } catch (e) {
      update(round.id, { error: (e as Error).message, status: "Failed" });
    }
  };

  // ---------------- Process 3 ----------------
  const runQuestions = async (round: QuestionRound) => {
    const ctx = context(round);
    try {
      let r14 = round.r14;
      if (!r14) {
        update(round.id, { status: "Model is selecting relevant columns (r14)…", error: undefined });
        r14 = (await post<{ r14: FocusItem[] }>("/api/p3/focus", ctx)).r14;
        update(round.id, { r14 });
      }
      update(round.id, { status: "Model is writing questions (r15)…", error: undefined });
      const r15 = (await post<{ r15: string[] }>("/api/p3/questions", { ...ctx, r14 })).r15;
      update(round.id, { r15, status: "Pick a question" });
    } catch (e) {
      update(round.id, { error: (e as Error).message, status: "Failed" });
    }
  };

  const pickQuestion = async (round: QuestionRound, r16: string) => {
    update(round.id, { r16, status: "Model is designing charts (r17)…", error: undefined });
    try {
      const r17 = (await post<{ r17: AnswerChart[] }>("/api/p3/answer-charts", { ...context(round), r16 })).r17;
      update(round.id, { r17, status: "Done", done: true });
      onLoopBack(); // tool_1 execute → r7_1
    } catch (e) {
      update(round.id, { error: (e as Error).message, status: "Failed" });
    }
  };

  const start = (kind: Round["kind"]) => {
    if (!r9 || !r10) return;
    const base = { id: nextId++, r9, r10, status: "Starting…", done: false };
    const round: Round = kind === "insights" ? { ...base, kind } : { ...base, kind };
    setRounds((rs) => [round, ...rs]);
    if (round.kind === "insights") runInsights(round);
    else runQuestions(round);
  };

  const retry = (round: Round) => {
    if (round.kind === "insights") runInsights(round);
    else if (round.r16 && !round.r17) pickQuestion(round, round.r16);
    else runQuestions(round);
  };

  return (
    <div className="panel-body">
      {r9 && r10 ? (
        <div className="selection-box">
          <div><b>Selection (r9):</b> {r10.description}</div>
          <div className="muted small">{r10.count} rows · {Math.round(r10.share * 100)}% of data (r10)</div>
          <div className="row">
            <button className="primary" onClick={() => start("insights")}>Find insights</button>
            <button className="primary" onClick={() => start("questions")}>Suggest questions</button>
          </div>
        </div>
      ) : (
        <p className="muted">Brush a range or click a category on a dashboard chart to make a selection, then ask for insights or questions about it.</p>
      )}

      {rounds.map((round) => (
        <div key={round.id} className={`round ${round.done ? "round-done" : ""}`}>
          <div className="round-head">
            <b>#{round.id} {round.kind === "insights" ? "Insights" : "Questions"}</b>
            <span className="muted small">{round.r10.description} · {round.r10.count} rows</span>
          </div>
          {!round.done && !round.error && round.status !== "Pick a question" && <Loading text={round.status} />}
          {round.error && <ErrorBox text={round.error} onRetry={() => retry(round)} />}

          {round.kind === "insights" && (
            <>
              {round.r11 && (
                <details>
                  <summary className="small">Analyses chosen by the model (r11) and results (r12)</summary>
                  <ul className="small">
                    {round.r11.map((a, i) => (
                      <li key={i}><code>{a.kind}({a.column}{a.column2 ? `, ${a.column2}` : ""})</code> — {a.why}</li>
                    ))}
                  </ul>
                  {round.r12 && <ul className="small">{round.r12.map((r, i) => <li key={i}>{i}. {r.summary}</li>)}</ul>}
                </details>
              )}
              {round.r13 && (
                <ol className="insights">
                  {round.r13.map((ev) => (
                    <li key={ev.resultIndex}>
                      <div className="score"><div style={{ width: `${Math.round(ev.score * 100)}%` }} /></div>
                      <div>
                        <b>{ev.headline}</b> <span className="muted small">({Math.round(ev.score * 100)})</span>
                        <div className="small">{ev.explanation}</div>
                        <div className="small muted">{round.r12?.[ev.resultIndex]?.summary}</div>
                      </div>
                    </li>
                  ))}
                </ol>
              )}
            </>
          )}

          {round.kind === "questions" && (
            <>
              {round.r14 && (
                <div className="chips">
                  {round.r14.map((f) => <span key={f.column} className="chip" title={f.reason}>{f.column}</span>)}
                </div>
              )}
              {round.r15 && (
                <div className="questions">
                  {round.r15.map((q) => (
                    <button key={q} disabled={!!round.r16 && !round.error} className={`question ${round.r16 === q ? "active" : ""}`} onClick={() => pickQuestion(round, q)}>{q}</button>
                  ))}
                </div>
              )}
              {round.r17 && (
                <div className="answer-charts">
                  {round.r17.map((c, i) => (
                    <figure key={i}>
                      <figcaption><b>{c.title}</b> <span className="muted small">({c.scope === "selection" ? "selected rows" : "all rows"})</span></figcaption>
                      <AnswerChartView chart={c} r1={r1} r6={r6} r9={round.r9} />
                      <p className="small muted">{c.rationale}</p>
                    </figure>
                  ))}
                </div>
              )}
            </>
          )}
        </div>
      ))}
    </div>
  );
}

/** tool_1 execute for r17: renders an answer chart over all rows or the rows of the round's selection. */
function AnswerChartView({ chart, r1, r6, r9 }: { chart: AnswerChart; r1: DataProfile; r6: Row[]; r9: DataSelection }) {
  const rows = useMemo(() => (chart.scope === "selection" ? r6.filter((row) => rowInSelection(row, r9, r1)) : r6), [chart.scope, r6, r9, r1]);
  const spec = useMemo(() => toVegaLite(chart, r1, { kind: "standalone" }), [chart, r1]);
  return <VegaChart spec={spec} rows={rows} />;
}
