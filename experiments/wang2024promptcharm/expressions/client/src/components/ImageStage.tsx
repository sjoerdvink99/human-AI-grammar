// Centre view: current image_1 with
//  - process 6 (hover token → attention map → related tokens → token_explanation_view),
//  - process 7 (select tokens → attention_factors → model_2 generate → expand),
//  - process 8 (paint inpainting_mask → inpainting_prompt → model_3 modify → expand).
import { useEffect, useMemo, useRef, useState } from "react";
import { api, svgUrl } from "../api.ts";
import { composeVersionRecord, type AppState } from "../state.ts";
import { useTask } from "../useTask.ts";
import { drawHeatmap } from "../heatmap.ts";
import { attentionMapFor, relatedTokens } from "../../../shared/attention.ts";
import { MASK_GRID, type InpaintingMask } from "../../../shared/types.ts";
import { SaliencyView } from "./SaliencyView.tsx";

type Mode = "explain" | "inpaint";
const emptyMask = (): InpaintingMask => Array.from({ length: MASK_GRID }, () => new Array(MASK_GRID).fill(false));

export function ImageStage({ app }: { app: AppState }) {
  const rec = app.current;
  const task = useTask();
  const [mode, setMode] = useState<Mode>("explain");
  const [hoveredToken, setHoveredToken] = useState<number | null>(null); // hovered_token
  const [selectedTokens, setSelectedTokens] = useState<Set<number>>(new Set()); // selected_attention_tokens
  const [factors, setFactors] = useState<Record<number, number>>({}); // attention_factors
  const [mask, setMask] = useState<InpaintingMask>(emptyMask); // inpainting_mask
  const [inpaintingPrompt, setInpaintingPrompt] = useState("");
  const [brush, setBrush] = useState(3);
  const heatRef = useRef<HTMLCanvasElement>(null);
  const maskRef = useRef<HTMLCanvasElement>(null);
  const painting = useRef<null | boolean>(null);

  useEffect(() => {
    setSelectedTokens(new Set());
    setFactors({});
    setHoveredToken(null);
    setMask(emptyMask());
  }, [rec?.id]);

  // Process 6: tool_1 extract → selected_attention_map; tool_4 match → related_tokens.
  const selectedAttentionMap = rec && hoveredToken !== null ? attentionMapFor(rec.attentionMaps, hoveredToken) : null;
  const related = useMemo(
    () => (rec && hoveredToken !== null ? relatedTokens(rec.attentionMaps, rec.tokenSaliency, hoveredToken) : []),
    [rec, hoveredToken],
  );
  useEffect(() => {
    if (heatRef.current) drawHeatmap(heatRef.current, mode === "explain" ? selectedAttentionMap : null);
  }, [selectedAttentionMap, mode]);

  // Draw mask overlay.
  useEffect(() => {
    const c = maskRef.current;
    const ctx = c?.getContext("2d");
    if (!c || !ctx) return;
    ctx.clearRect(0, 0, c.width, c.height);
    if (mode !== "inpaint") return;
    const cell = c.width / MASK_GRID;
    ctx.fillStyle = "rgba(80, 140, 255, 0.5)";
    mask.forEach((row, y) => row.forEach((on, x) => on && ctx.fillRect(x * cell, y * cell, cell, cell)));
  }, [mask, mode]);

  if (!rec) {
    return (
      <section className="panel stage empty">
        <p className="hint">Describe an idea and press <strong>Refine &amp; generate</strong> to create the first image.</p>
      </section>
    );
  }

  const tokens = rec.crossAttention.tokens;

  const toggleToken = (i: number) => {
    const n = new Set(selectedTokens);
    if (n.has(i)) {
      n.delete(i);
      const f = { ...factors };
      delete f[i];
      setFactors(f);
    } else {
      n.add(i);
      setFactors({ ...factors, [i]: factors[i] ?? 1.5 });
    }
    setSelectedTokens(n);
  };

  // Process 7: model_2 generate with attention_factors; tool_3 extract; tool_1 translate; tool_1 expand.
  const generateAdjusted = () =>
    task.run("Re-generating with adjusted attention (model 2)…", async () => {
      const gen = await api.generate(rec.prompt, factors);
      app.addVersion(composeVersionRecord(rec.prompt, gen, "reweight", rec.id, { attentionFactors: factors }));
    });

  // Process 8: model_3 modify; tool_1 expand. Inpainting does not recompute attention; it is carried over.
  const runInpaint = () =>
    task.run("Inpainting (model 3)…", async () => {
      const { svg } = await api.inpaint(rec.svg, mask, inpaintingPrompt);
      app.addVersion({
        ...rec,
        id: `v${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`,
        parentId: rec.id,
        kind: "inpaint",
        createdAt: Date.now(),
        svg,
        inpaintingPrompt,
        attentionFactors: undefined,
        attentionInherited: true,
      });
      setInpaintingPrompt("");
    });

  const paintAt = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (painting.current === null) return;
    const r = e.currentTarget.getBoundingClientRect();
    const cx = Math.floor(((e.clientX - r.left) / r.width) * MASK_GRID);
    const cy = Math.floor(((e.clientY - r.top) / r.height) * MASK_GRID);
    const rad = brush / 2;
    setMask((m) => {
      const n = m.map((row) => row.slice());
      for (let y = Math.floor(cy - rad); y <= cy + rad; y++)
        for (let x = Math.floor(cx - rad); x <= cx + rad; x++)
          if (y >= 0 && x >= 0 && y < MASK_GRID && x < MASK_GRID && (x - cx) ** 2 + (y - cy) ** 2 <= rad * rad + 0.5) n[y][x] = painting.current!;
      return n;
    });
  };
  const maskEmpty = !mask.some((r) => r.some(Boolean));

  return (
    <section className="panel stage">
      <div className="tabs" role="tablist">
        <button role="tab" aria-selected={mode === "explain"} className={mode === "explain" ? "active" : ""} onClick={() => setMode("explain")}>Explain &amp; tune</button>
        <button role="tab" aria-selected={mode === "inpaint"} className={mode === "inpaint" ? "active" : ""} onClick={() => setMode("inpaint")}>Inpaint</button>
        <span className="version-tag">{rec.kind} · {new Date(rec.createdAt).toLocaleTimeString()}</span>
      </div>

      {/* token_explanation_view: image + heat map of hovered token */}
      <div className="image-wrap">
        <img src={svgUrl(rec.svg)} alt={rec.prompt} />
        <canvas ref={heatRef} width={256} height={256} className="overlay heat" />
        <canvas
          ref={maskRef}
          width={512}
          height={512}
          className={`overlay mask ${mode === "inpaint" ? "active" : ""}`}
          onPointerDown={(e) => { if (mode !== "inpaint") return; painting.current = !e.altKey && e.button === 0; e.currentTarget.setPointerCapture(e.pointerId); paintAt(e); }}
          onPointerMove={paintAt}
          onPointerUp={() => (painting.current = null)}
          onContextMenu={(e) => e.preventDefault()}
        />
        {task.busy && <div className="busy-cover"><span className="spinner" /> {task.busy}</div>}
      </div>
      {task.error && <p className="error">{task.error} <button className="link" onClick={task.clearError}>dismiss</button></p>}

      {mode === "explain" && (
        <>
          <h3>Token attention {rec.attentionInherited && <span className="badge" title="Inpainting does not recompute attention">from parent version</span>}</h3>
          <SaliencyView
            record={rec}
            hoveredToken={hoveredToken}
            relatedTokens={related.map((r) => r.index)}
            selectedTokens={selectedTokens}
            onHover={setHoveredToken}
            onToggle={toggleToken}
          />
          <p className="explain-caption">
            {hoveredToken !== null && tokens[hoveredToken] ? (
              <>
                <strong>{tokens[hoveredToken].text}</strong> — {((rec.tokenSaliency[hoveredToken] ?? 0) * 100).toFixed(1)}% of attention.
                {related.length ? <> Attends to the same area as {related.map((r) => <em key={r.index}> {tokens[r.index].text}</em>)}.</> : " No other token shares this area."}
              </>
            ) : (
              "Hover a word to see where it shows up in the image. Click words to adjust their attention."
            )}
          </p>
          {selectedTokens.size > 0 && (
            <div className="tuner">
              <h3>Adjust attention</h3>
              {[...selectedTokens].map((i) => (
                <label key={i} className="slider-row">
                  <span>{tokens[i]?.text}</span>
                  <input type="range" min={0} max={3} step={0.1} value={factors[i] ?? 1} onChange={(e) => setFactors({ ...factors, [i]: Number(e.target.value) })} />
                  <output>{(factors[i] ?? 1).toFixed(1)}×</output>
                </label>
              ))}
              <button className="primary" disabled={!!task.busy} onClick={generateAdjusted}>Generate with adjusted attention</button>
            </div>
          )}
        </>
      )}

      {mode === "inpaint" && (
        <div className="inpaint-controls">
          <p className="hint">Paint the area to change (Alt-drag erases).</p>
          <div className="row">
            <label>Brush <input type="range" min={1} max={8} value={brush} onChange={(e) => setBrush(Number(e.target.value))} /></label>
            <button onClick={() => setMask(emptyMask())} disabled={maskEmpty}>Clear mask</button>
          </div>
          <input placeholder="What should appear in the painted area?" value={inpaintingPrompt} onChange={(e) => setInpaintingPrompt(e.target.value)} />
          <button className="primary" disabled={!!task.busy || maskEmpty || !inpaintingPrompt.trim()} onClick={runInpaint}>Inpaint</button>
        </div>
      )}
    </section>
  );
}
