// P3: chat (r11) → reply (r13) + plan (r14); plan feedback (r15) loops back.
// P4: next action (r16) with Run / Skip (r17); results (r19) appended to the conversation (r10).
import { useEffect, useRef, useState } from "react";
import { post, type AppState } from "./api";

const FN_LABEL: Record<string, string> = {
  footage_overview: "Footage overview", brainstorm: "Brainstorm", search_footage: "Search footage", storyboard: "Storyboard",
};

export default function ChatPanel({ state, act }: { state: AppState; act: (fn: () => Promise<unknown>) => Promise<void> }) {
  const [text, setText] = useState("");
  const [sentMessage, setSentMessage] = useState<string | null>(null);
  const end = useRef<HTMLDivElement>(null);
  const busy = state.busy.agent || state.busy.step;
  const pendingIdx = state.plan.findIndex((s) => s.status === "pending");
  const hasPending = pendingIdx >= 0;

  useEffect(() => end.current?.scrollIntoView({ behavior: "smooth" }), [state.chat.length, state.plan.length, sentMessage]);

  const send = (mode: "message" | "feedback") => {
    const message = text.trim();
    if (!message) return;
    setText("");
    setSentMessage(message);
    void act(() => post("/api/chat", { message, mode })).then(() => setSentMessage(null));
  };

  return (
    <section className="panel chat">
      <h2>Assistant
        <button className="link" disabled={busy} onClick={() => act(() => post("/api/chat/clear", {}))}>clear</button>
      </h2>
      <div className="messages">
        {!state.chat.length && <p className="hint">Ask for an overview of your footage, video ideas, a search (“find clips with the beach”), or a storyboard of the timeline.</p>}
        {state.chat.map((m, i) => (
          <div key={i} className={`msg ${m.role}`}>
            {m.role === "tool" && m.call && <div className="call">⚙ {FN_LABEL[m.call.fn]}{"query" in m.call.args && m.call.args.query ? `: “${m.call.args.query}”` : ""}{"direction" in m.call.args && m.call.args.direction ? ` (${m.call.args.direction})` : ""}</div>}
            <div className="content">{m.content}</div>
            {m.ideas && <ol>{m.ideas.map((idea, j) => <li key={j}>{idea}</li>)}</ol>}
          </div>
        ))}
        {sentMessage && state.busy.agent && !state.chat.some((m) => m.content.endsWith(sentMessage)) && <div className="msg user">{sentMessage}</div>}
        {state.busy.agent && <div className="msg assistant typing">Thinking…</div>}
        {state.plan.length > 0 && (
          <div className="plan">
            <b>Plan</b>
            <ol>
              {state.plan.map((s, i) => (
                <li key={i} className={`${s.status} ${i === pendingIdx ? "next" : ""}`}>
                  <span>{s.text}</span>
                  <em>{s.status === "pending" ? (i === pendingIdx ? (state.busy.step ? "running…" : "next") : "") : s.status}</em>
                  {i === pendingIdx && !state.busy.step && (
                    <span className="decide">
                      <button className="btn primary small" disabled={busy} onClick={() => act(() => post("/api/plan/step", { decision: "run" }))}>Run</button>
                      <button className="btn small" disabled={busy} onClick={() => act(() => post("/api/plan/step", { decision: "skip" }))}>Skip</button>
                    </span>
                  )}
                </li>
              ))}
            </ol>
          </div>
        )}
        <div ref={end} />
      </div>
      <form className="composer" onSubmit={(e) => { e.preventDefault(); send("message"); }}>
        <textarea value={text} onChange={(e) => setText(e.target.value)} rows={2} disabled={busy}
          placeholder={hasPending ? "Message, or feedback to revise the plan…" : "Message the assistant…"}
          onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send("message"); } }} />
        <div className="row">
          <button className="btn primary" disabled={busy || !text.trim()}>Send</button>
          {hasPending && <button type="button" className="btn" disabled={busy || !text.trim()} onClick={() => send("feedback")}>Revise plan</button>}
        </div>
      </form>
    </section>
  );
}
