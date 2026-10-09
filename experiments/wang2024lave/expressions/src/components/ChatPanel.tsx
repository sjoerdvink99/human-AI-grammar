// Processes 3 and 4: editing commands, the action plan with revisions, and approval of each next action.
import { useEffect, useRef, useState } from "react";
import type { ActionApproval, ChatMessage, Plan } from "../../shared/types.ts";

interface Props {
  history: ChatMessage[]; // conversation_history_1
  plan: Plan | null; // editing_goal_1 + action_plan_1
  next: { index: number; text: string } | null; // next_action_1
  busy: string | null;
  onCommand: (command: string) => void; // editing_command_1
  onRevise: (revision: string) => void; // plan_revision_1
  onApproval: (a: ActionApproval) => void; // action_approval_1
  onClear: () => void;
}

export function ChatPanel(p: Props) {
  const [command, setCommand] = useState("");
  const [revision, setRevision] = useState("");
  const endRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [p.history.length, p.plan, p.busy]);

  return (
    <aside className="chat">
      <div className="panel-head">
        <h2>Editing agent</h2>
        <div className="spacer" />
        <button className="link" onClick={p.onClear}>new conversation</button>
      </div>
      <div className="messages">
        {p.history.length === 0 && (
          <div className="muted hint">
            Tell the agent what you want to make, e.g. <i>“Give me an overview of my footage”</i>, <i>“Find clips of the beach and
            storyboard a short travel video”</i>, or <i>“Brainstorm video ideas”</i>.
          </div>
        )}
        {p.history.map((m, i) => (
          <div key={i} className={`msg ${m.role}`}>
            {m.role === "action" && <div className="msg-label">action</div>}
            <div className="msg-text">{m.text}</div>
            {m.ideas && (
              <ol className="ideas">
                {m.ideas.map((idea, j) => (
                  <li key={j}>
                    {idea}{" "}
                    <button className="link" onClick={() => setCommand(`Let's make this: ${idea}`)}>use</button>
                  </li>
                ))}
              </ol>
            )}
          </div>
        ))}
        {p.plan && (
          <div className="plan">
            <div className="plan-goal">
              <b>Goal:</b> {p.plan.goal}
            </div>
            <ol>
              {p.plan.actions.map((a, i) => (
                <li key={i} className={`${a.status} ${p.next?.index === i ? "next" : ""}`}>
                  {a.text} {a.status !== "pending" && <span className="muted">({a.status})</span>}
                </li>
              ))}
            </ol>
            {p.next ? (
              <div className="next-action">
                <div>
                  Next: <b>{p.next.text}</b>
                </div>
                <button className="btn primary" disabled={!!p.busy} onClick={() => p.onApproval("approve")}>Approve & run</button>
                <button className="btn" disabled={!!p.busy} onClick={() => p.onApproval("skip")}>Skip</button>
              </div>
            ) : (
              <div className="muted">All actions handled.</div>
            )}
            <form
              className="revise"
              onSubmit={(e) => {
                e.preventDefault();
                if (!revision.trim()) return;
                p.onRevise(revision.trim());
                setRevision("");
              }}
            >
              <input value={revision} onChange={(e) => setRevision(e.target.value)} placeholder="Revise the plan…" disabled={!!p.busy} />
              <button className="btn" disabled={!!p.busy || !revision.trim()}>Revise</button>
            </form>
          </div>
        )}
        {p.busy && <div className="msg assistant thinking">{p.busy}</div>}
        <div ref={endRef} />
      </div>
      <form
        className="composer"
        onSubmit={(e) => {
          e.preventDefault();
          if (!command.trim() || p.busy) return;
          p.onCommand(command.trim());
          setCommand("");
        }}
      >
        <textarea
          value={command}
          onChange={(e) => setCommand(e.target.value)}
          placeholder="What do you want to do?"
          rows={2}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              (e.currentTarget.form as HTMLFormElement).requestSubmit();
            }
          }}
        />
        <button className="btn primary" disabled={!!p.busy || !command.trim()}>Send</button>
      </form>
    </aside>
  );
}
