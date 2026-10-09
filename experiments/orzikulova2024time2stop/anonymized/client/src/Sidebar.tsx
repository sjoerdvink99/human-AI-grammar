// r9 (classifier, with version history) and r8 (training set), always visible once trained.
import { useEffect, useState } from "react";
import type { ClientState } from "./api";
import type { Run } from "./App";

export function Sidebar({ state, run }: { state: ClientState; run: Run }) {
  const latest = state.classifiers[state.classifiers.length - 1];
  const [version, setVersion] = useState(latest.version);
  useEffect(() => setVersion(latest.version), [latest.version]);
  const shown = state.classifiers.find((c) => c.version === version) ?? latest;
  const prev = state.classifiers.find((c) => c.version === shown.version - 1);
  const [tab, setTab] = useState<"classifier" | "data">("classifier");

  return (
    <aside className="sidebar card">
      <nav className="subtabs">
        <button className={tab === "classifier" ? "active" : ""} onClick={() => setTab("classifier")}>Classifier v{latest.version}</button>
        <button className={tab === "data" ? "active" : ""} onClick={() => setTab("data")}>Training set ({state.trainingSet.length})</button>
      </nav>
      {tab === "classifier" ? (
        <>
          <div className="row">
            <select value={version} onChange={(e) => setVersion(Number(e.target.value))}>
              {[...state.classifiers].reverse().map((c) => (
                <option key={c.version} value={c.version}>
                  v{c.version} · {c.trainingSize} rows · {new Date(c.createdAt).toLocaleTimeString()}
                </option>
              ))}
            </select>
            {shown.version !== latest.version && (
              <button onClick={() => run(`Reverting to v${shown.version}`, "p2/revert", { version: shown.version })}>Revert to this</button>
            )}
          </div>
          {shown.notes && <p className="notes">{shown.notes}</p>}
          <Dsl source={shown.dsl} previous={prev?.dsl} />
        </>
      ) : (
        <table className="compact">
          <thead><tr><th>label</th><th>text</th></tr></thead>
          <tbody>
            {[...state.trainingSet].reverse().map((r) => (
              <tr key={r.id}>
                <td><span className="tag">{r.label}</span></td>
                <td>
                  {r.text}
                  {r.rationale.length > 0 && <div className="muted">because: {r.rationale.join(", ")}</div>}
                  {r.avoid.length > 0 && <div className="muted">ignore: {r.avoid.join(", ")}</div>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </aside>
  );
}

/** Syntax-highlighted DSL; lines added since the previous version are marked. */
function Dsl({ source, previous }: { source: string; previous?: string }) {
  const before = new Set((previous ?? "").split("\n").map((l) => l.trim()));
  return (
    <pre className="dsl">
      {source.split("\n").map((line, i) => {
        const isNew = previous !== undefined && !before.has(line.trim());
        let m: RegExpMatchArray | null;
        let body: React.ReactNode = line;
        if ((m = line.match(/^(\s*)(label)\s+(\S+)/))) body = <>{m[1]}<span className="kw">label</span> <span className="lbl">{m[3]}</span></>;
        else if ((m = line.match(/^(\s*)(bias)\s+(\S+)/))) body = <>{m[1]}<span className="kw">bias</span> <span className="num">{m[3]}</span></>;
        else if ((m = line.match(/^(\s*)([+-][\d.]+)\s+(".*")/)))
          body = <>{m[1]}<span className={m[2].startsWith("-") ? "neg" : "pos"}>{m[2]}</span> <span className="str">{m[3]}</span></>;
        else if (line.trim().startsWith("#")) body = <span className="cmt">{line}</span>;
        return <div key={i} className={isNew ? "new" : ""}>{body}</div>;
      })}
    </pre>
  );
}
