import { useEffect, useRef, useState } from "react";
import type { ChatItem } from "../chat.ts";
import type { ViewId } from "../../../shared/types.ts";

interface Props {
  items: ChatItem[];
  mode: "direct" | "question";
  setMode: (m: "direct" | "question") => void;
  busy: boolean;
  onChooseQuestion: (itemId: string, q: string) => void; // P3 human select chosen_question
  onAsk: (q: string) => void; // P4 human specify question
  onShowSources: (ids: number[], view: ViewId) => void;
  hasHighlight: boolean;
  onClearHighlight: () => void;
}

const pct = (x: number) => `${Math.round(x * 100)}%`;
const typeLabel = (t: string) => t.replace(/_/g, " ");

export default function ChatPanel(p: Props) {
  const [q, setQ] = useState("");
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => {
    end.current?.scrollIntoView({ behavior: "smooth" });
  }, [p.items.length]);

  return (
    <aside className="chat" data-tour="chat">
      <div className="chat-head">
        <strong>Assistant</strong>
        <div className="seg" role="tablist" aria-label="Exploration mode">
          <button className={p.mode === "direct" ? "on" : ""} onClick={() => p.setMode("direct")} title="Process 2: the assistant computes and explains insights for each selection">
            Recommend insights
          </button>
          <button className={p.mode === "question" ? "on" : ""} onClick={() => p.setMode("question")} title="Process 3: the assistant suggests questions about each selection">
            Suggest questions
          </button>
        </div>
      </div>
      <div className="chat-body">
        {p.items.length === 0 && (
          <div className="hint">
            Select data in any view (brush the scatterplot or timeline, click a bar or a table row). The assistant will{" "}
            {p.mode === "direct" ? "recommend insights" : "suggest questions"} for your selection. You can also ask a free question below.
          </div>
        )}
        {p.items.map((it) => {
          switch (it.kind) {
            case "selection":
              return (
                <div key={it.id} className="msg sel">
                  ▸ Selected <b>{it.count}</b> reviews: {it.text}
                </div>
              );
            case "progress":
              return (
                <div key={it.id} className="msg progress">
                  {it.stages.map((s, i) => (
                    <div key={i} className={`stage ${s.status}`}>
                      <span className="dot" /> {s.label}
                    </div>
                  ))}
                </div>
              );
            case "assessed":
              return (
                <div key={it.id} className="msg bot">
                  <div className="msg-title">Recommended insights</div>
                  <div className="calls">
                    Functions: {it.calls.map((c) => `${c.name}(${Object.values(c.args).join(", ")})`).join(" · ")}
                  </div>
                  {it.insights.length === 0 && <div className="muted">No insights could be computed for this selection.</div>}
                  <ol>
                    {it.insights.map((ins) => (
                      <li key={ins.id}>
                        <div className="ins-head">
                          <span className="score" title="relevance assessed by the model">
                            <span style={{ width: pct(ins.score) }} />
                          </span>
                          <span className="muted">{ins.view}</span>
                        </div>
                        <div>{ins.explanation}</div>
                        <div className="detail">{ins.description}</div>
                      </li>
                    ))}
                  </ol>
                  <div className="muted small">Annotated in the views and saved to the interaction stream.</div>
                </div>
              );
            case "questions":
              return (
                <div key={it.id} className="msg bot">
                  <div className="msg-title">Suggested questions</div>
                  <div className="chips small">
                    Looking for: {it.types.map((t) => <span key={t} className="chip type">{typeLabel(t)}</span>)}
                  </div>
                  <div className="qlist">
                    {it.questions.map((qq) => (
                      <button
                        key={qq}
                        className={`qbtn ${it.chosen === qq ? "chosen" : ""}`}
                        disabled={!!it.chosen || it.stale || p.busy}
                        onClick={() => p.onChooseQuestion(it.id, qq)}
                      >
                        {qq}
                      </button>
                    ))}
                  </div>
                  {it.stale && !it.chosen && <div className="muted small">Selection changed; these questions are no longer active.</div>}
                </div>
              );
            case "textInsights":
              return (
                <div key={it.id} className="msg bot">
                  <div className="msg-title">Findings: {it.question}</div>
                  <ol>
                    {it.insights.map((f, i) => (
                      <li key={i}>
                        {f.finding} <span className="muted small">({f.evidence.length} reviews · {f.view})</span>
                      </li>
                    ))}
                  </ol>
                  <div className="muted small">Annotated in the views and saved to the interaction stream.</div>
                </div>
              );
            case "user":
              return (
                <div key={it.id} className="msg user">
                  {it.text}
                </div>
              );
            case "answer":
              return (
                <div key={it.id} className="msg bot">
                  <div>{it.answer}</div>
                  {it.sources.length > 0 && (
                    <button className="link" onClick={() => p.onShowSources(it.sources, it.view)}>
                      Highlight {it.sources.length} source review{it.sources.length > 1 ? "s" : ""}
                    </button>
                  )}
                </div>
              );
            case "info":
              return (
                <div key={it.id} className="msg info">
                  {it.text}
                </div>
              );
            case "error":
              return (
                <div key={it.id} className="msg error">
                  {it.text} {it.retry && <button onClick={it.retry}>Retry</button>}
                </div>
              );
          }
        })}
        <div ref={end} />
      </div>
      {p.hasHighlight && (
        <button className="clear-hi" onClick={p.onClearHighlight}>
          Clear answer highlight
        </button>
      )}
      <form
        className="chat-input"
        onSubmit={(e) => {
          e.preventDefault();
          if (!q.trim() || p.busy) return;
          p.onAsk(q.trim());
          setQ("");
        }}
      >
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Ask about the displayed data…" />
        <button disabled={p.busy || !q.trim()}>Ask</button>
      </form>
    </aside>
  );
}
