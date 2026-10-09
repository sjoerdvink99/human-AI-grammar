// All versions of (assessment_rules: artifact formal), newest first, with a line diff to the previous version.
import type { RulesVersion } from "../api.ts";
import RulesCode from "./RulesCode.tsx";

export default function RulesHistory({ rules }: { rules: RulesVersion[] }) {
  return (
    <main className="page">
      {[...rules].reverse().map((r, i, arr) => {
        const prev = arr[i + 1];
        const prevLines = new Set(prev?.text.split("\n") ?? []);
        const curLines = new Set(r.text.split("\n"));
        const removed = prev ? prev.text.split("\n").filter((l) => l && !curLines.has(l)) : [];
        return (
          <section key={r.version} className="card">
            <h2>
              Rules v{r.version} {i === 0 && <span className="pill">current</span>}
            </h2>
            <p className="muted small">
              {new Date(r.createdAt).toLocaleString()} · {r.note}
            </p>
            <RulesCode text={r.text} changed={prev ? (l) => !prevLines.has(l) : undefined} removed={removed} />
          </section>
        );
      })}
    </main>
  );
}
