import type { BrowserItem } from "../../../shared/types";
import { findSpans } from "../../../shared/tools/spans";

/** Result Details Panel (result_details_1/2): selected images with prompts, hyper-parameters, highlighted keyword spans. */
export function ResultDetails({ items, contextKeywords, onRemove, onClear, onChooseFinal }: {
  items: BrowserItem[]; contextKeywords: string[]; onRemove: (id: string) => void; onClear: () => void;
  onChooseFinal: (i: BrowserItem) => void;
}) {
  return (
    <section className="panel details">
      <h2>
        Result details <span className="muted">({items.length} selected)</span>
        {items.length > 0 && <button className="link right" onClick={onClear}>clear</button>}
      </h2>
      {!items.length && <p className="hint">Click images in the browser (shift-click to add) or use brush select to compare them here.</p>}
      <div className="cards">
        {items.map((i) => (
          <div key={i.id} className={`card ${i.kind}`}>
            <img src={i.url} alt="" />
            <div className="card-body">
              <div className="card-head">
                <span className={`badge ${i.kind}`}>{i.kind === "generated" ? "generated" : "DiffusionDB"}</span>
                <span className="muted">cfg {i.guidanceScale} · seed {i.seed}{i.similarity !== undefined ? ` · sim ${i.similarity.toFixed(2)}` : ""}</span>
                <button className="link" onClick={() => onRemove(i.id)} title="Remove from selection">✕</button>
              </div>
              <p className="prompt"><Highlighted text={i.prompt} keywords={contextKeywords} /></p>
              {i.kind === "generated" && <button className="small" onClick={() => onChooseFinal(i)}>★ Choose as final</button>}
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}

/** [tool match] context_keywords -> matching_prompt_spans; [tool modify] -> highlighted text */
function Highlighted({ text, keywords }: { text: string; keywords: string[] }) {
  const spans = findSpans(text, keywords);
  const out: React.ReactElement[] = [];
  let pos = 0;
  spans.forEach(([s, e], k) => {
    if (s > pos) out.push(<span key={`t${k}`}>{text.slice(pos, s)}</span>);
    out.push(<mark key={`m${k}`}>{text.slice(s, e)}</mark>);
    pos = e;
  });
  out.push(<span key="end">{text.slice(pos)}</span>);
  return <>{out}</>;
}
