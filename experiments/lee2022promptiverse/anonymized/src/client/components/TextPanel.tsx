// Process 5: r5 -> [tool_2 select] r15* -> [tool_2 generate] r16* -> [tool_2 compose] r17* -> [tool_2 compose] r18*
import { useState } from "react";
import type { Chain, ConceptGraph, Paragraph, Section, Sentence } from "../../shared/types";
import { composeParagraphs, composeSections, generateSentences, sectionsToMarkdown, selectChains } from "../../shared/tool2";

interface Out { r15: Chain[]; r16: Sentence[]; r17: Paragraph[]; r18: Section[] }

export function TextPanel({ r5, onClose }: { r5: ConceptGraph; onClose: () => void }) {
  const run = (): Out => {
    const r15 = selectChains(r5);
    const r16 = generateSentences(r5, r15);
    const r17 = composeParagraphs(r15, r16, r5);
    const r18 = composeSections(r5, r15, r17);
    return { r15, r16, r17, r18 };
  };
  const [out, setOut] = useState<Out>(run);
  const [tab, setTab] = useState<"r18" | "r17" | "r16" | "r15">("r18");
  const label = (id: string) => r5.nodes.find((n) => n.id === id)?.label ?? id;
  const md = sectionsToMarkdown(out.r18);

  return (
    <div className="text-panel">
      <div className="text-head">
        <strong>Text from map</strong>
        <div className="tabs">
          {([["r15", "Paths"], ["r16", "Sentences"], ["r17", "Paragraphs"], ["r18", "Sections"]] as const).map(([k, t]) => (
            <button key={k} className={tab === k ? "active" : ""} onClick={() => setTab(k)}>
              {t} ({out[k].length})
            </button>
          ))}
        </div>
        <div className="row">
          <button onClick={() => setOut(run())}>Regenerate from current map</button>
          <button onClick={() => navigator.clipboard.writeText(md)}>Copy Markdown</button>
          <button className="link" onClick={onClose}>Close</button>
        </div>
      </div>
      <div className="text-body">
        {out.r15.length === 0 && <p className="hint">The map has no links yet — add links to generate text.</p>}
        {tab === "r15" &&
          out.r15.map((c, i) => (
            <div key={i} className="path">
              <span className="tag">path {i + 1}</span>
              {c.edgeIds.map((eid, j) => {
                const e = r5.edges.find((x) => x.id === eid)!;
                return (
                  <span key={eid}>
                    {j === 0 && <span className="chip">{label(e.source)}</span>}
                    <span className="arrow"> —{e.relation}→ </span>
                    <span className="chip">{label(e.target)}</span>
                  </span>
                );
              })}
            </div>
          ))}
        {tab === "r16" && (
          <ol>
            {out.r16.map((s) => (
              <li key={s.edgeId}>
                <span className="tag">path {s.chain + 1}</span> {s.text}
              </li>
            ))}
          </ol>
        )}
        {tab === "r17" && out.r17.map((p, i) => <p key={i}>{p.text}</p>)}
        {tab === "r18" &&
          out.r18.map((s) => (
            <section key={s.component}>
              <h4>{s.heading}</h4>
              {s.text.split("\n\n").map((p, i) => (
                <p key={i}>{p}</p>
              ))}
            </section>
          ))}
      </div>
    </div>
  );
}
