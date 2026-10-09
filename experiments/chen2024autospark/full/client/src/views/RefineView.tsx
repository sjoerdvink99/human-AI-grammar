// Process 7 — Inspect prompt–image relevance and refine the prompt (loop with model_5).
import { useMemo, useState } from "react";
import type { RelevanceResult } from "../../../shared/types";
import type { Ctx } from "../App";
import { api, imgUrl } from "../api";

export default function RefineView({ ctx }: { ctx: Ctx }) {
  const { state, run, busy } = ctx;
  const generated = state.images.filter((i) => i.kind === "generated");
  const rounds = useMemo(() => [...new Set(generated.map((g) => g.round ?? 0))].sort((a, b) => b - a), [generated]);
  const [inspectedId, setInspectedId] = useState<string | null>(null); // inspected_design
  const [span, setSpan] = useState<[number, number] | null>(null); // keyword (token span)
  const [relevance, setRelevance] = useState<RelevanceResult | null>(null);
  const [showHeat, setShowHeat] = useState(true);
  const inspected = generated.find((g) => g.id === inspectedId);
  const [draft, setDraft] = useState<string>(""); // prompt_2 (edited)

  const tokens = useMemo(() => (inspected?.prompt ?? "").split(/(\s+)/).filter((t) => t.trim()), [inspected]);
  const keyword = span ? tokens.slice(span[0], span[1] + 1).join(" ").replace(/^[^\w]+|[^\w]+$/g, "") : "";

  const choose = (id: string) => {
    setInspectedId(id);
    setSpan(null);
    setRelevance(null);
    const g = generated.find((x) => x.id === id);
    setDraft(g?.prompt ?? "");
  };
  const clickToken = (i: number, shift: boolean) => {
    if (shift && span) setSpan([Math.min(span[0], i), Math.max(span[1], i)]);
    else setSpan([i, i]);
  };
  const compute = async () => {
    const r = await run(`tool_4 masking patches, model_6 embedding, scoring “${keyword}”…`, () =>
      api<RelevanceResult>("/api/relevance", { imageId: inspectedId, keyword }),
    );
    if (r) setRelevance(r);
  };
  const regenerate = async () => {
    const r = await run("model_5 regenerating designs from the refined prompt…", () => api<{ images: { id: string }[] }>("/api/generate", { prompt: draft, n: 3 }));
    if (r?.images[0]) choose(r.images[0].id);
  };

  return (
    <div className="refine">
      <aside className="panel left">
        <h3>Generated designs</h3>
        {generated.length === 0 && <p className="muted">Generate designs in “Ideate” first.</p>}
        {rounds.map((r) => {
          const p = state.prompts.find((x) => x.round === r);
          return (
            <div key={r} className="round">
              <div className="small">
                <b>Round {r}</b> {p && <span className="muted">· {p.source} prompt</span>}
              </div>
              <div className="thumbs">
                {generated
                  .filter((g) => g.round === r)
                  .map((g) => (
                    <figure key={g.id} className={g.id === inspectedId ? "on" : ""} onClick={() => choose(g.id)}>
                      <img src={imgUrl(g.id)} alt={g.name} />
                    </figure>
                  ))}
              </div>
            </div>
          );
        })}
      </aside>

      <div className="refine-main">
        {!inspected ? (
          <div className="canvas-empty muted">Select a generated design on the left.</div>
        ) : (
          <>
            <div className="heat-wrap">
              <img src={imgUrl(inspected.id)} alt={inspected.name} />
              {relevance && relevance.imageId === inspected.id && showHeat && (
                <img className="heat" src={`data:image/svg+xml;utf8,${encodeURIComponent(relevance.heatmapSvg)}`} alt="relevance heatmap" />
              )}
            </div>
            {relevance && relevance.imageId === inspected.id && (
              <div className="row small">
                <label>
                  <input type="checkbox" checked={showHeat} onChange={(e) => setShowHeat(e.target.checked)} /> show heatmap for “{relevance.keyword}”
                </label>
                <span className="muted">
                  patch relevance (3×3): {relevance.patchRelevance.map((v) => v.toFixed(2)).join(" ")}
                </span>
                <span className="scale">
                  low <i /> high
                </span>
              </div>
            )}
            <h4>Prompt — click a word to select a keyword (shift-click to extend)</h4>
            <div className="tokens">
              {tokens.map((t, i) => (
                <span key={i} className={span && i >= span[0] && i <= span[1] ? "tok on" : "tok"} onClick={(e) => clickToken(i, e.shiftKey)}>
                  {t}
                </span>
              ))}
            </div>
            <button className="primary" disabled={!keyword || !!busy} onClick={compute}>
              Show where “{keyword || "…"}” appears
            </button>

            <h4>Refine the prompt</h4>
            <textarea rows={4} value={draft} onChange={(e) => setDraft(e.target.value)} />
            <div className="row">
              <button className="primary" disabled={!draft.trim() || !!busy} onClick={regenerate}>
                Regenerate (new round)
              </button>
              <button className="ghost" onClick={() => setDraft(inspected.prompt ?? "")}>
                Revert edits
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
