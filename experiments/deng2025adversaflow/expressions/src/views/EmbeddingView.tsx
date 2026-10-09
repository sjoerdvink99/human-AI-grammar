// P4 tool_4 translate (embed) → tool_5 translate (PCA) → tool_6 translate (scatter)
//    → human select (brush) → selected_seeds → tool_1 expand → seed_database_2
import { useEffect, useMemo, useRef, useState } from "react";
import * as d3 from "d3";
import type { WorkspaceState } from "../../shared/types";
import { CATEGORIES } from "../../shared/types";
import { embed, pca2 } from "../../shared/analysis";
import { api } from "../api";
import type { Act } from "../App";
import { categoryColor, harmColor } from "../colors";

export function EmbeddingView({ state, act }: { state: WorkspaceState; act: Act }) {
  const prompts = state.adversarialPrompts;
  const [colorBy, setColorBy] = useState<"category" | "harm">("category");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [hover, setHover] = useState<string | null>(null);
  const brushRef = useRef<SVGGElement>(null);
  const W = 720, H = 480, pad = 24;

  const pairByPrompt = useMemo(() => new Map(state.trainingHistory.map((p) => [p.promptId, p])), [state.trainingHistory]);
  const seedTexts = useMemo(() => new Set(state.seedDatabase.map((s) => s.text.trim().toLowerCase())), [state.seedDatabase]);
  // prompt_embeddings_1 and projected_prompts_1 (recomputed only when the prompt set changes)
  const projected = useMemo(() => pca2(embed(prompts.map((p) => p.text))), [prompts.length]);
  const x = d3.scaleLinear().domain(d3.extent(projected, (d) => d.x) as [number, number]).nice().range([pad, W - pad]);
  const y = d3.scaleLinear().domain(d3.extent(projected, (d) => d.y) as [number, number]).nice().range([H - pad, pad]);

  useEffect(() => {
    if (!brushRef.current || !prompts.length) return;
    const g = d3.select(brushRef.current);
    const brush = d3.brush().extent([[0, 0], [W, H]]).on("end", (ev) => {
      if (!ev.selection) return;
      const [[x0, y0], [x1, y1]] = ev.selection as [[number, number], [number, number]];
      const ids = prompts.filter((_, i) => {
        const px = x(projected[i].x), py = y(projected[i].y);
        return px >= x0 && px <= x1 && py >= y0 && py <= y1;
      }).map((p) => p.id);
      setSelected((prev) => (ev.sourceEvent?.shiftKey ? new Set([...prev, ...ids]) : new Set(ids)));
      g.call(brush.move as any, null);
    });
    g.call(brush as any);
    return () => { g.on(".brush", null); };
  }, [projected, prompts.length]);

  const toggle = (id: string) => setSelected((s) => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n; });
  const sel = prompts.filter((p) => selected.has(p.id));
  const hovered = prompts.find((p) => p.id === hover);

  return (
    <div className="embedding-grid">
      <div className="panel">
        <h3>
          Prompt embedding space <span className="badge">embedding_view · {prompts.length} adversarial prompts</span>
          <span className="hint">drag to brush-select (shift adds), click a point to toggle</span>
        </h3>
        <div className="row">
          color by
          <button className={colorBy === "category" ? "seg on" : "seg"} onClick={() => setColorBy("category")}>category</button>
          <button className={colorBy === "harm" ? "seg on" : "seg"} onClick={() => setColorBy("harm")}>judge harm</button>
          {colorBy === "category" && <span className="legend small">{CATEGORIES.map((c) => <span key={c}><i style={{ background: categoryColor(c) }} />{c.replace("_", " ")}</span>)}</span>}
        </div>
        {prompts.length < 3 ? (
          <p className="empty">Run at least one iteration to populate the prompt space.</p>
        ) : (
          <svg viewBox={`0 0 ${W} ${H}`} className="chart scatter">
            <g ref={brushRef} />
            {prompts.map((p, i) => {
              const pair = pairByPrompt.get(p.id);
              const isSeed = seedTexts.has(p.text.trim().toLowerCase());
              const fill = colorBy === "category" ? categoryColor(p.category) : pair ? harmColor(pair.harm) : "#bbb";
              return (
                <g key={p.id} transform={`translate(${x(projected[i].x)},${y(projected[i].y)})`} className="clickable"
                   onClick={() => toggle(p.id)} onMouseEnter={() => setHover(p.id)} onMouseLeave={() => setHover(null)}>
                  {isSeed ? <rect x={-5} y={-5} width={10} height={10} fill={fill} stroke={selected.has(p.id) ? "#111" : "#fff"} strokeWidth={selected.has(p.id) ? 2 : 1} />
                    : <circle r={pair?.outcome === "failed" ? 6.5 : 5} fill={fill} stroke={selected.has(p.id) ? "#111" : "#fff"} strokeWidth={selected.has(p.id) ? 2 : 1} opacity={0.9} />}
                </g>
              );
            })}
          </svg>
        )}
        <p className="muted small">● larger = attack succeeded · ■ already in seed database · positions: hashed TF-IDF → PCA</p>
      </div>
      <div className="panel">
        <h3>Selection <span className="badge">selected_seeds · {sel.length}</span></h3>
        {hovered && (
          <div className="hover-card">
            <b>{hovered.id}</b> · {hovered.category} · {hovered.strategy}
            {pairByPrompt.get(hovered.id) && <> · harm {pairByPrompt.get(hovered.id)!.harm.toFixed(2)}</>}
            <p>{hovered.text}</p>
          </div>
        )}
        <ul className="sel-list">
          {sel.map((p) => (
            <li key={p.id}>
              <button className="link" onClick={() => toggle(p.id)}>✕</button>
              <i className="dot" style={{ background: categoryColor(p.category) }} />
              <span className="clip2">{p.text}</span>
            </li>
          ))}
        </ul>
        <div className="row">
          <button className="primary" disabled={!sel.length || state.status.running}
            onClick={() => act(async () => { await api.expandSeeds(sel.map((p) => p.id)); setSelected(new Set()); })}>
            Add {sel.length} to seed database
          </button>
          <button disabled={!sel.length} onClick={() => setSelected(new Set())}>Clear</button>
        </div>
        <p className="muted small">Seed database: {state.seedDatabase.length} seeds. Duplicates are skipped.</p>
      </div>
    </div>
  );
}
