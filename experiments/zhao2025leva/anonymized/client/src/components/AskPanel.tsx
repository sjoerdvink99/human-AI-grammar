// Process 4: (r1) + (r6) + (r7)* -> [human specify] -> + (r18) -> [model generate]~ -> (r7)* + (r19) + (r20)*
//            -> [tool_1 execute] -> (r19) + (r21)*
import { useMemo, useState } from "react";
import type { DashboardSpec, DataProfile, Highlight, Row } from "../../../shared/types";
import { toVegaLite } from "../../../shared/vegalite";
import { post } from "../api";
import { VegaChart } from "./VegaChart";
import { ErrorBox, Loading } from "./Status";

interface Answer { id: number; r18: string; r19?: string; r20?: Highlight[]; error?: string }
let nextId = 1;

export function AskPanel({ r1, r6, r8 }: { r1: DataProfile; r6: Row[]; r8: DashboardSpec }) {
  const [r18, setR18] = useState("");
  const [answers, setAnswers] = useState<Answer[]>([]);
  const [busy, setBusy] = useState(false);

  const ask = async (question: string, id = nextId++) => {
    if (!question.trim()) return;
    setBusy(true);
    setAnswers((as) => [{ id, r18: question }, ...as.filter((a) => a.id !== id)]);
    try {
      const out = await post<{ r19: string; r20: Highlight[] }>("/api/p4/ask", { r1, r6, r8, r18: question });
      setAnswers((as) => as.map((a) => (a.id === id ? { ...a, ...out } : a)));
      setR18("");
    } catch (e) {
      setAnswers((as) => as.map((a) => (a.id === id ? { ...a, error: (e as Error).message } : a)));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="panel-body">
      <p className="muted">Ask a question about the data. The model answers and points to the supporting parts of the dashboard charts.</p>
      <form onSubmit={(e) => { e.preventDefault(); ask(r18); }}>
        <textarea rows={3} value={r18} onChange={(e) => setR18(e.target.value)} placeholder="e.g. Which store has the longest waits, and does that hurt ratings?"
          onKeyDown={(e) => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) ask(r18); }} />
        <button className="primary" disabled={busy || !r18.trim()}>Ask</button>
      </form>
      {answers.map((a) => (
        <div key={a.id} className="round">
          <div className="round-head"><b>Q:</b> {a.r18}</div>
          {!a.r19 && !a.error && <Loading text="Model is answering (r19, r20)…" />}
          {a.error && <ErrorBox text={a.error} onRetry={() => ask(a.r18, a.id)} />}
          {a.r19 && <p className="answer">{a.r19}</p>}
          {a.r20 && a.r20.length === 0 && <p className="muted small">No chart highlights.</p>}
          {a.r20?.map((h, i) => <HighlightedView key={i} h={h} r1={r1} r6={r6} r8={r8} />)}
        </div>
      ))}
    </div>
  );
}

/** tool_1 execute: an r21 chart, the dashboard view re-rendered with the r20 highlight. */
function HighlightedView({ h, r1, r6, r8 }: { h: Highlight; r1: DataProfile; r6: Row[]; r8: DashboardSpec }) {
  const view = r8.views.find((v) => v.id === h.viewId);
  const spec = useMemo(() => (view ? toVegaLite(view.spec, r1, { kind: "standalone", highlight: h }) : null), [view, r1, h]);
  if (!view || !spec) return null;
  return (
    <figure>
      <figcaption className="small"><span className="view-id">{view.id}</span> {view.spec.title} — highlighted {h.values?.join(", ") ?? h.range?.join(" – ")}</figcaption>
      <VegaChart spec={spec} rows={r6} />
    </figure>
  );
}
