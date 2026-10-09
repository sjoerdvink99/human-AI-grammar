// Process 4: [tool evaluate] → r15 diagnostics; [human modify] → r10_3 in a highlighted editor;
// Apply → [tool assign] r11_3 → [tool evaluate] r12 (a new "edited" round).
import { useEffect, useMemo, useRef, useState } from "react";
import type { ConditionDiagnostic, Project, Round } from "../../../shared/types.ts";
import { parseRules } from "../../../shared/rules.ts";
import { api } from "../api.ts";
import { Delta, pct } from "./ui.tsx";

interface Props {
  project: Project;
  round: Round | null;
  run: (fn: () => Promise<Project>) => Promise<void>;
  onApplied: () => void;
}

function highlight(src: string) {
  const re = /(#.*$)|("(?:[^"\\]|\\.)*")|\b(IF|AND|THEN)\b|(-?\b\d+(?:\.\d+)?\b)|\b(true|false)\b|(!=|>=|<=|=|>|<)/gim;
  return src.split("\n").map((line, i) => {
    const parts: React.ReactNode[] = [];
    let last = 0;
    for (const m of line.matchAll(re)) {
      if (m.index! > last) parts.push(line.slice(last, m.index));
      const cls = m[1] ? "cm" : m[2] ? "str" : m[3] ? "kw" : m[4] || m[5] ? "num" : "op";
      parts.push(
        <span key={m.index} className={cls}>
          {m[0]}
        </span>,
      );
      last = m.index! + m[0].length;
    }
    parts.push(line.slice(last));
    return (
      <div key={i}>
        {parts}
        {"​"}
      </div>
    );
  });
}

export default function RuleEditor({ project, round, run, onApplied }: Props) {
  const [source, setSource] = useState(round?.rulesSource ?? "");
  const [diag, setDiag] = useState<ConditionDiagnostic[] | null>(null);
  const preRef = useRef<HTMLPreElement>(null);

  useEffect(() => {
    setSource(round?.rulesSource ?? "");
    if (!round) return;
    setDiag(null);
    api.diagnose().then(setDiag, () => setDiag([])); // [tool evaluate] → r15
  }, [round]);

  const { rules, errors } = useMemo(() => parseRules(source, project.schema, project.labels.vocabulary), [source, project.schema, project.labels.vocabulary]);
  const baseRules = useMemo(() => (round ? parseRules(round.rulesSource).rules : []), [round]);
  const dirty = source !== (round?.rulesSource ?? "");

  if (!project.records.length) return <p className="hint pad">Extract attributes first.</p>;

  return (
    <div className="pad editor-panel">
      <p className="hint">
        One rule per line: <code>IF attr = "value" AND num &gt; 2 THEN "label"</code>. First matching rule wins; unmatched images get “?”.
        Attributes: {project.schema.map((a) => <code key={a.name}>{a.name}</code>).reduce<React.ReactNode[]>((acc, x, i) => (i ? [...acc, " ", x] : [x]), [])}
      </p>
      <div className="code">
        <pre ref={preRef} aria-hidden>
          {highlight(source)}
        </pre>
        <textarea
          spellCheck={false}
          value={source}
          onChange={(e) => setSource(e.target.value)}
          onScroll={(e) => {
            preRef.current!.scrollTop = e.currentTarget.scrollTop;
            preRef.current!.scrollLeft = e.currentTarget.scrollLeft;
          }}
        />
      </div>
      {errors.length > 0 && (
        <ul className="errors">
          {errors.map((e, i) => (
            <li key={i}>
              line {e.line}: {e.message}
            </li>
          ))}
        </ul>
      )}
      <div className="row">
        <button className="primary" disabled={!dirty || errors.length > 0} onClick={() => run(() => api.applyRules(source)).then(onApplied)}>
          Apply {rules.length} rule{rules.length === 1 ? "" : "s"}
        </button>
        <button disabled={!dirty} onClick={() => setSource(round?.rulesSource ?? "")}>
          Discard changes
        </button>
      </div>

      <h3>What each condition contributes <small>(round {round?.n ?? "—"})</small></h3>
      {!round && <p className="hint">Label images first to learn rules, or type rules above.</p>}
      {round && diag === null && <p className="hint">Computing…</p>}
      {diag && diag.length === 0 && round && <p className="hint">No rules to diagnose.</p>}
      {diag && diag.length > 0 && (
        <table className="diag">
          <thead>
            <tr>
              <th>Rule</th>
              <th>Change</th>
              <th title="images this rule decides after the change">Δ images</th>
              <th title="agreement with known labels after the change">Known acc.</th>
            </tr>
          </thead>
          <tbody>
            {diag.map((d, i) => (
              <tr key={i} className={d.condition === -1 ? "whole" : ""}>
                <td title={baseRules[d.rule] ? `→ ${baseRules[d.rule].label}` : ""}>{d.rule + 1}</td>
                <td>{d.text}</td>
                <td>
                  <Delta v={d.deltaWins} />
                </td>
                <td>
                  {pct(d.goldAccuracyWithout)} <Delta v={d.deltaGoldAccuracy} unit="%" />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
