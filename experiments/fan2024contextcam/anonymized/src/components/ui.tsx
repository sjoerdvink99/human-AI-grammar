import { useState, type ReactNode } from "react";
import { EDIT_TYPES, type EditType, type TermRecord, type TermScores, type TermSelection } from "../../shared/types";

export type Status = "idle" | "running" | "done" | "error";

/** Runs one transformation with loading / error state (the `~` handling). */
export function useStep<A extends unknown[], R>(fn: (...a: A) => Promise<R>) {
  const [status, setStatus] = useState<Status>("idle");
  const [error, setError] = useState<string>("");
  const run = async (...a: A): Promise<R> => {
    setStatus("running");
    setError("");
    try {
      const r = await fn(...a);
      setStatus("done");
      return r;
    } catch (e) {
      setStatus("error");
      setError(e instanceof Error ? e.message : String(e));
      throw e;
    }
  };
  const reset = () => {
    setStatus("idle");
    setError("");
  };
  return { status, error, run, reset };
}

/** A step card labelled with the grammar transformation it implements. */
export function Step(props: {
  op: string; // e.g. "[model_1 assign]"
  title: string;
  produces?: string; // e.g. "r3 relevance + r4 concreteness"
  status?: Status;
  error?: string;
  generative?: boolean;
  onRetry?: () => void;
  children?: ReactNode;
}) {
  const { status = "idle" } = props;
  return (
    <section className={`step step-${status}`}>
      <header>
        <span className="op">{props.op}{props.generative ? "~" : ""}</span>
        <h3>{props.title}</h3>
        {props.produces && <span className="produces">→ {props.produces}</span>}
        <span className="spacer" />
        {status === "running" && <span className="spinner" aria-label="running" />}
        {props.onRetry && (status === "done" || status === "error") && (
          <button className="ghost" onClick={props.onRetry}>{props.generative ? "Regenerate" : "Retry"}</button>
        )}
      </header>
      {status === "error" && <p className="error">⚠ {props.error}</p>}
      {props.children}
    </section>
  );
}

export function svgUrl(svg: string) {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

export function SvgView({ svg, label }: { svg: string; label?: string }) {
  return (
    <figure className="svgview">
      <img src={svgUrl(svg)} alt={label ?? "generated image"} />
      {label && <figcaption>{label}</figcaption>}
    </figure>
  );
}

/** r2 + r3 + r4 (+ selections r5/r6) as a table with bars. */
export function TermTable(props: { record: TermRecord; scores?: TermScores; selections?: { name: string; sel: TermSelection; cls: string }[] }) {
  const { record, scores, selections = [] } = props;
  return (
    <table className="terms">
      <thead>
        <tr>
          <th>term (r2)</th>
          <th>count</th>
          <th>relevance</th>
          <th>concreteness</th>
          <th>selected</th>
        </tr>
      </thead>
      <tbody>
        {record.terms.map((t) => {
          const hit = selections.find((s) => s.sel.terms.includes(t.term));
          return (
            <tr key={t.term} className={hit?.cls}>
              <td>{t.term}</td>
              <td className="num">{t.count}</td>
              <td><Bar v={scores?.relevance[t.term]} /></td>
              <td><Bar v={scores?.concreteness[t.term]} /></td>
              <td>{hit ? <span className={`chip ${hit.cls}`}>{hit.name}</span> : ""}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

function Bar({ v }: { v?: number }) {
  if (v === undefined) return <span className="muted">–</span>;
  return (
    <span className="bar" title={v.toFixed(2)}>
      <span style={{ width: `${Math.round(v * 100)}%` }} />
      <em>{v.toFixed(2)}</em>
    </span>
  );
}

export function SelectionNote({ name, sel, cls }: { name: string; sel: TermSelection; cls: string }) {
  return (
    <div className="selnote">
      <span className={`chip ${cls}`}>{name}</span> {sel.terms.join(", ")}
      {sel.rationale && <p className="muted">{sel.rationale}</p>}
    </div>
  );
}

/** A collection (…)* with human select. */
export function IdeaList(props: { items: string[]; picked?: string; onPick?: (s: string) => void; actionLabel?: string }) {
  return (
    <ol className="ideas">
      {props.items.map((it, i) => (
        <li key={i} className={props.picked === it ? "picked" : ""}>
          <span>{it}</span>
          {props.onPick && (
            <button onClick={() => props.onPick!(it)} disabled={props.picked === it}>
              {props.picked === it ? "Selected" : props.actionLabel ?? "Select"}
            </button>
          )}
        </li>
      ))}
    </ol>
  );
}

/** r18 / r28 — categorical edit type, shown as the fixed set with the model's choice highlighted. */
export function EditTypeChips({ value }: { value?: EditType }) {
  return (
    <div className="chips">
      {EDIT_TYPES.map((t) => (
        <span key={t} className={`chip ${t === value ? "on" : "off"}`}>{t}</span>
      ))}
    </div>
  );
}

export function Prose({ text }: { text: string }) {
  return <div className="prose">{text.split(/\n+/).map((p, i) => <p key={i}>{p}</p>)}</div>;
}

export function CopyButton({ text }: { text: string }) {
  const [ok, setOk] = useState(false);
  return (
    <button className="ghost" onClick={() => navigator.clipboard.writeText(text).then(() => { setOk(true); setTimeout(() => setOk(false), 1200); })}>
      {ok ? "Copied" : "Copy"}
    </button>
  );
}
