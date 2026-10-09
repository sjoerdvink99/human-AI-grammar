// r7 (artifact formal) shown with syntax highlighting; values changed from r5 by r6 are marked with the edit's reason.
import { parsePatch } from "../../shared/patch.ts";
import type { PatchEdit } from "../../shared/types.ts";

export function PatchView({ patch, base, edits, rejected }: { patch: string; base?: string; edits: PatchEdit[]; rejected: string[] }) {
  let baseValues: Record<string, Record<string, string | number>> | null = null;
  try {
    baseValues = base ? parsePatch(base).values : null;
  } catch {
    baseValues = null;
  }
  const reasonFor = (s: string, p: string) => edits.find((e) => e.section === s && e.param === p)?.reason;

  return (
    <div className="patch">
      <pre className="code">
        {patch
          .trimEnd()
          .split("\n")
          .map((line, i) => {
            if (line.startsWith("#")) return <div key={i} className="tok-comment">{line}</div>;
            if (line.startsWith("patch")) return (
              <div key={i}>
                <span className="tok-kw">patch</span> <span className="tok-str">{line.slice(6)}</span>
              </div>
            );
            const [section, ...pairs] = line.split(" ");
            return (
              <div key={i}>
                <span className="tok-section">{section.padEnd(7)}</span>
                {pairs.map((pair) => {
                  const [k, v] = pair.split("=");
                  const before = baseValues?.[section]?.[k];
                  const changed = before !== undefined && String(before) !== v;
                  return (
                    <span key={k} className={changed ? "tok-changed" : ""} title={changed ? `${before} → ${v}: ${reasonFor(section, k) ?? ""}` : undefined}>
                      {" "}
                      <span className="tok-key">{k}</span>=<span className="tok-val">{v}</span>
                    </span>
                  );
                })}
              </div>
            );
          })}
      </pre>
      <details>
        <summary>
          {edits.length} edits applied{rejected.length ? `, ${rejected.length} rejected` : ""}
        </summary>
        <table className="edits">
          <tbody>
            {edits.map((e, i) => (
              <tr key={i}>
                <td className="mono">
                  {e.section}.{e.param}
                </td>
                <td className="mono">{String(e.value)}</td>
                <td>{e.reason}</td>
              </tr>
            ))}
            {rejected.map((r, i) => (
              <tr key={`r${i}`} className="rejected">
                <td colSpan={3}>✕ {r}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
      <button className="ghost small" onClick={() => navigator.clipboard.writeText(patch)}>
        Copy patch
      </button>
    </div>
  );
}
