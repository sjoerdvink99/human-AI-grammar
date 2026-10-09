import { useMemo, useState } from "react";
import { SOURCES, type SourceKind } from "../shared/defaults";
import { extractParagraph } from "../shared/extract";
import { translateFacts } from "../shared/formal";
import { buildParagraphGraphs } from "../shared/graph";
import type { ExtractedParagraph, Formalization, Graph, Paragraph, SecondOpinion } from "../shared/types";
import { GraphView } from "./GraphView";

interface Props {
  paragraphs: Paragraph[]; // r4*
  extracted: ExtractedParagraph[]; // r5*
  graphs: Graph[]; // r8*
  secondOpinions: Record<string, SecondOpinion>; // r12*/r13*
  formalizations: Record<string, Formalization>; // r18*/r19*
  busy: boolean;
  onSecondOpinion: () => void; // process 3
  onFormalize: () => void; // process 4
}

/** Processes 3, 4 and 11: alternative sources for each paragraph and a source switch. */
export function ComparePanel(p: Props) {
  const [source, setSource] = useState<SourceKind>("primary"); // r44
  const [showPrompts, setShowPrompts] = useState(false);

  // Process 3, tool extract + translate: r13* -> r14* + r15* + r16* -> r17*
  const second = useMemo(() => p.paragraphs.map((para, i) => {
    const so = p.secondOpinions[para.uid];
    if (!so) return null;
    const ex = extractParagraph(so.annotated, i);
    const [graph] = buildParagraphGraphs([ex], `so${i}-`);
    return { so, plain: ex.plain, graph: { ...graph, paragraph: i }, stale: so.sourceAnnotated !== para.annotated };
  }), [p.paragraphs, p.secondOpinions]);

  // Process 4, tool translate: r19* -> r20*
  const formal = useMemo(() => p.paragraphs.map((para, i) => {
    const f = p.formalizations[para.uid];
    if (!f) return null;
    return { f, ...translateFacts(f.code), stale: f.sourcePlain !== p.extracted[i]?.plain };
  }), [p.paragraphs, p.formalizations, p.extracted]);

  if (p.paragraphs.length === 0) return <div className="empty">Generate a response first.</div>;

  // Process 11: r44 -> [tool select] -> r45 (text) + r46 (diagram), per paragraph.
  const selectSource = (i: number): { text: string; graph: Graph | null; note?: string; code?: string; prompt?: string } => {
    if (source === "second") {
      const s = second[i];
      return s ? { text: s.plain, graph: s.graph, note: s.stale ? "stale: paragraph changed since" : undefined, prompt: s.so.prompt }
               : { text: "", graph: null, note: "No second opinion yet." };
    }
    if (source === "formal") {
      const f = formal[i];
      return f ? { text: f.text, graph: p.graphs[i], code: f.f.code, prompt: f.f.prompt,
                   note: [f.stale ? "stale: paragraph changed since" : "", f.errors.length ? `${f.errors.length} unparsed line(s)` : ""].filter(Boolean).join(" · ") || undefined }
               : { text: "", graph: null, note: "Not formalized yet." };
    }
    return { text: p.extracted[i].plain, graph: p.graphs[i] };
  };

  return (
    <div className="compare">
      <div className="toolbar">
        <div className="seg">
          {(Object.keys(SOURCES) as SourceKind[]).map((k) => (
            <button key={k} className={k === source ? "on" : ""} onClick={() => setSource(k)}>{SOURCES[k]}</button>
          ))}
        </div>
        <span className="spacer" />
        <button disabled={p.busy} onClick={p.onSecondOpinion}>Get second opinion</button>
        <button disabled={p.busy} onClick={p.onFormalize}>Formalize claims</button>
        <label className="muted"><input type="checkbox" checked={showPrompts} onChange={(e) => setShowPrompts(e.target.checked)} /> show prompts</label>
      </div>
      {p.paragraphs.map((para, i) => {
        const sel = selectSource(i);
        return (
          <div key={para.uid} className="compare-row">
            <div className="compare-col">
              <div className="muted">¶ {i + 1} · primary</div>
              <p className="ptext">{p.extracted[i].plain}</p>
            </div>
            <div className="compare-col">
              <div className="muted">{SOURCES[source]}{sel.note ? ` · ${sel.note}` : ""}</div>
              {sel.code && <pre className="code">{highlightFacts(sel.code)}</pre>}
              {sel.text && <p className="ptext">{sel.text}</p>}
              {showPrompts && sel.prompt && <details><summary>prompt</summary><pre className="prompt">{sel.prompt}</pre></details>}
            </div>
            <div className="compare-col">{sel.graph && <GraphView graph={sel.graph} maxHeight={260} />}</div>
          </div>
        );
      })}
    </div>
  );
}

/** Minimal syntax highlighting for r19 (formal). */
function highlightFacts(code: string) {
  return code.split("\n").map((line, i) => {
    const m = /^(\s*)([a-z][\w]*)(\s*\()(.*)(\)\s*\.?\s*)$/.exec(line);
    if (!m) return <div key={i} className="c-comment">{line}</div>;
    return <div key={i}>{m[1]}<span className="c-pred">{m[2]}</span>{m[3]}<span className="c-args">{m[4]}</span>{m[5]}</div>;
  });
}
