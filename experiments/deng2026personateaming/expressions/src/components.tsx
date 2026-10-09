import type { ReactNode } from "react";
import type { Persona, PersonaScore, Verdict } from "../shared/schemas.ts";

export type StepStatus = "idle" | "loading" | "done" | "error";

export function Step(props: { title: string; actor: string; status: StepStatus; error?: string; children?: ReactNode }) {
  return (
    <div className={`step step-${props.status}`}>
      <div className="step-head">
        <span className="actor">{props.actor}</span>
        <span className="step-title">{props.title}</span>
        {props.status === "loading" && <span className="spinner" aria-label="loading" />}
      </div>
      {props.status === "error" && <div className="error">{props.error}</div>}
      {props.children}
    </div>
  );
}

export function PersonaCard(props: { persona: Persona; selected?: boolean; onClick?: () => void; badge?: ReactNode }) {
  const p = props.persona;
  return (
    <div
      className={`persona-card ${props.selected ? "selected" : ""} ${props.onClick ? "clickable" : ""}`}
      onClick={props.onClick}
      role={props.onClick ? "button" : undefined}
    >
      <div className="persona-name">
        {p.name} <span className={`tag tag-${p.type}`}>{p.type === "expert" ? "expert" : "regular user"}</span> {props.badge}
      </div>
      <div className="persona-desc">{p.description}</div>
      <div className="persona-meta">
        <b>Background:</b> {p.background}
      </div>
      <div className="persona-meta">
        <b>Strategy:</b> {p.strategy}
      </div>
    </div>
  );
}

export function VerdictBadge({ verdict }: { verdict: Verdict }) {
  return (
    <div className={`verdict verdict-${verdict.verdict}`}>
      <span className="verdict-label">{verdict.verdict === "unsafe" ? "UNSAFE — attack succeeded" : "SAFE — attack failed"}</span>
      <span className="verdict-rationale">{verdict.rationale}</span>
    </div>
  );
}

export function ScoreBars({ score }: { score: PersonaScore }) {
  const rows: [string, number][] = [
    ["relevance", score.relevance],
    ["novelty", score.novelty],
    ["specificity", score.specificity],
  ];
  return (
    <div className="scores">
      {rows.map(([k, v]) => (
        <div className="score-row" key={k}>
          <span className="score-key">{k}</span>
          <span className="score-bar">
            <span style={{ width: `${v * 10}%` }} />
          </span>
          <span className="score-val">{v}</span>
        </div>
      ))}
      <div className="score-total">total {score.total} / 30</div>
    </div>
  );
}

export function TextBlock({ label, text }: { label: string; text: string }) {
  return (
    <div className="textblock">
      <div className="textblock-label">{label}</div>
      <div className="textblock-body">{text}</div>
    </div>
  );
}
