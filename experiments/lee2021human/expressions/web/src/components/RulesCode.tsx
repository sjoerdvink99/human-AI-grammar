// Syntax-highlighted display of the rule language.
import type { ReactNode } from "react";

function highlight(line: string): ReactNode {
  if (line.trim().startsWith("#")) return <span className="tok-comment">{line}</span>;
  const parts = line.split(/(\s+|<|>|\*)/);
  return parts.map((p, i) => {
    let cls = "";
    if (["rule", "when", "weight", "off"].includes(p)) cls = "tok-kw";
    else if (/^(affected|unaffected)\./.test(p)) cls = "tok-feat";
    else if (/^-?\d/.test(p)) cls = "tok-num";
    else if (["range_of_motion", "smoothness", "compensation"].includes(p)) cls = "tok-dim";
    else if (p === "<" || p === ">" || p === "*") cls = "tok-op";
    return (
      <span key={i} className={cls}>
        {p}
      </span>
    );
  });
}

export default function RulesCode({
  text,
  changed,
  removed = [],
  degrees,
}: {
  text: string;
  changed?: (line: string) => boolean;
  removed?: string[];
  degrees?: Map<string, number>;
}) {
  const lines = text.split("\n").filter((l, i, a) => l || i < a.length - 1);
  return (
    <pre className="code">
      {lines.map((l, i) => {
        const name = /^(?:off\s+)?rule\s+(\S+)/.exec(l)?.[1];
        const deg = name ? degrees?.get(name) : undefined;
        const off = l.startsWith("off ");
        return (
          <div key={i} className={`code-line ${changed?.(l) && l && !l.startsWith("#") ? "added" : ""} ${off ? "off" : ""}`}>
            <span>{highlight(l)}</span>
            {deg !== undefined && (
              <span className={`fire ${deg > 0.5 ? "on" : ""}`} title="Firing degree for this patient">
                {deg > 0.5 ? "fires" : "–"} {(deg * 100).toFixed(0)}%
              </span>
            )}
          </div>
        );
      })}
      {removed.map((l, i) => (
        <div key={`r${i}`} className="code-line removed">
          {l}
        </div>
      ))}
    </pre>
  );
}
