// P7: r8_3 -> [tool translate] -> r21 (artifact formal), shown with syntax highlighting.
import { useMemo, useState, type ReactNode } from "react";
import { translateRubric } from "../translate";
import type { Dataset, Rubric } from "../types";

const KW = new Set(
  "def return import from if else elif for in while raise not and or is None True False class with as try except lambda".split(" "),
);

function highlight(code: string) {
  const re = /("""[\s\S]*?"""|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|#[^\n]*|\b[A-Za-z_]\w*\b|\d+)/g;
  const out: ReactNode[] = [];
  let last = 0;
  let k = 0;
  for (const m of code.matchAll(re)) {
    const t = m[0];
    out.push(code.slice(last, m.index));
    last = m.index! + t.length;
    let cls = "";
    if (t.startsWith('"') || t.startsWith("'")) cls = "tok-str";
    else if (t.startsWith("#")) cls = "tok-com";
    else if (KW.has(t)) cls = "tok-kw";
    else if (/^\d/.test(t)) cls = "tok-num";
    else if (/^[A-Z_]+$/.test(t)) cls = "tok-const";
    out.push(cls ? <span key={k++} className={cls}>{t}</span> : t);
  }
  out.push(code.slice(last));
  return out;
}

export function ExportView({ dataset, rubric }: { dataset: Dataset; rubric: Rubric }) {
  const code = useMemo(() => translateRubric(rubric.rules, dataset.labels, rubric.version), [rubric, dataset.labels]);
  const [copied, setCopied] = useState(false);
  const download = () => {
    const url = URL.createObjectURL(new Blob([code], { type: "text/x-python" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `rubric_v${rubric.version}.py`;
    a.click();
    URL.revokeObjectURL(url);
  };
  return (
    <section className="card">
      <div className="panel-head">
        <h3>Export rubric v{rubric.version} as code</h3>
        <div className="row gap">
          <button
            className="btn small"
            onClick={() => navigator.clipboard.writeText(code).then(() => (setCopied(true), setTimeout(() => setCopied(false), 1200)))}
          >
            {copied ? "Copied" : "Copy"}
          </button>
          <button className="btn small primary" onClick={download}>
            Download .py
          </button>
        </div>
      </div>
      <pre className="code">{highlight(code)}</pre>
    </section>
  );
}
