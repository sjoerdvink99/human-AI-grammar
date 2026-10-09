// P9: changes_1 (tool_1 extract) -> history_view_1 (tool_1 translate).
import { useMemo, useState } from "react";
import type { PromptTree } from "../../../shared/types.ts";
import { extractChanges } from "../../../shared/tools.ts";

export interface Version {
  id: number;
  label: string;
  tree: PromptTree;
  code: string;
  at: number;
}

export default function HistoryView({ versions }: { versions: Version[] }) {
  const [a, setA] = useState<number | null>(null);
  const [b, setB] = useState<number | null>(null);
  const va = versions.find((v) => v.id === a) ?? versions[0];
  const vb = versions.find((v) => v.id === b) ?? versions[versions.length - 1];
  const changes = useMemo(() => (va && vb ? extractChanges(va.tree, va.code, vb.tree, vb.code) : []), [va, vb]);

  if (versions.length === 0) return <div className="empty">History appears after the first code generation.</div>;

  const stepChanges = changes.filter((c) => c.kind !== "code-hunk");
  const codeChanges = changes.filter((c) => c.kind === "code-hunk");
  const picker = (value: Version, set: (id: number) => void) => (
    <select value={value.id} onChange={(e) => set(Number(e.target.value))}>
      {versions.map((v, i) => (
        <option key={v.id} value={v.id}>
          v{i + 1} · {v.label}
        </option>
      ))}
    </select>
  );

  return (
    <div className="history">
      <ol className="timeline">
        {versions.map((v, i) => (
          <li key={v.id} className={v.id === va.id ? "is-a" : v.id === vb.id ? "is-b" : ""}>
            <span className="vnum">v{i + 1}</span> {v.label}{" "}
            <span className="hint">{new Date(v.at).toLocaleTimeString()}</span>
          </li>
        ))}
      </ol>
      <div className="compare">
        Compare {picker(va, setA)} → {picker(vb, setB)}
      </div>
      {changes.length === 0 && <div className="empty">No differences.</div>}
      {stepChanges.length > 0 && (
        <section>
          <h4>Prompt steps</h4>
          {stepChanges.map((c, i) => (
            <div key={i} className={`change ${c.kind}`}>
              {c.kind === "step-added" && (
                <>
                  <span className="ck">+ added {c.path}</span> <ins>{c.after}</ins>
                </>
              )}
              {c.kind === "step-removed" && (
                <>
                  <span className="ck">− removed {c.path}</span> <del>{c.before}</del>
                </>
              )}
              {c.kind === "step-edited" && (
                <>
                  <span className="ck">~ edited {c.path}</span> <del>{c.before}</del> → <ins>{c.after}</ins>
                </>
              )}
            </div>
          ))}
        </section>
      )}
      {codeChanges.length > 0 && (
        <section>
          <h4>Code</h4>
          {codeChanges.map(
            (c, i) =>
              c.kind === "code-hunk" && (
                <pre key={i} className="hunk">
                  <div className="hunk-head">
                    @@ −{c.oldStart} +{c.newStart} @@
                  </div>
                  {c.removed.map((l, j) => (
                    <div key={`r${j}`} className="del-line">
                      − {l}
                    </div>
                  ))}
                  {c.added.map((l, j) => (
                    <div key={`a${j}`} className="add-line">
                      + {l}
                    </div>
                  ))}
                </pre>
              ),
          )}
        </section>
      )}
    </div>
  );
}
