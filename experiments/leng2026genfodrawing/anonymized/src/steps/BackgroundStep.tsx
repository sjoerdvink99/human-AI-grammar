// Stage 5 — P1.19 model_4 generate (r21), P1.20 tool_1 select (r22), P1.21 human select (r23),
// P1.22 model_5 translate (r24), P1.23 tool_2 compose (r25).
// Process 4 — human modify (r17_3, r18_2, r20_2), model_4 generate (r21_2), tool_1 select → back to the gallery.
import { useState } from "react";
import { post } from "../api.ts";
import { Panel, Status, useTask } from "../components.tsx";
import { LayoutSketchEditor, renderSketch } from "../LayoutSketchEditor.tsx";
import { composePoster, svgToDataUrl } from "../lib/canvas.ts";
import { formatSize, type Layout } from "../../shared/schemas.ts";
import type { BackgroundRound, StepProps, Stroke } from "../state.ts";

interface Draft { layout: Layout; strokes: Stroke[]; bgPrompt: string }

export function BackgroundStep({ s, patch, next }: StepProps) {
  const task = useTask();
  const [viewRound, setViewRound] = useState<number>(-1); // -1 = latest
  const [draft, setDraft] = useState<Draft>();
  if (!s.layout || !s.sketch || !s.bgPrompt || !s.productCutout) return <p className="hint">Compose a background prompt first.</p>;
  const { w, h } = formatSize(s.brief.format);

  async function generate(layout: Layout, strokes: Stroke[], bgPrompt: string) {
    const sketch = renderSketch(layout, strokes, w, h);
    await task.run("model_4 is painting background candidates (this can take a minute)…", async () => {
      const r = await post<{ backgrounds: string[]; generated: number; errors: string[] }>("/api/background/generate", {
        productCutout: s.productCutout!.url, layout, sketch, bgPrompt, format: s.brief.format, count: 3,
      });
      const round: BackgroundRound = { bgPrompt, layout, sketch, sketchStrokes: strokes, backgrounds: r.backgrounds, generated: r.generated, errors: r.errors };
      // Loop closes: the edited versions become the current r17/r18/r20.
      patch({ layout, sketchStrokes: strokes, sketch, bgPrompt, bgRounds: [...s.bgRounds, round] });
      setViewRound(-1); setDraft(undefined);
      if (!r.backgrounds.length) throw new Error(`No valid background came back (${r.generated} generated). ${r.errors.join("; ")}`);
    });
  }

  async function harmonizeAndCompose() {
    if (!s.chosenBackground) return;
    await task.run("model_5 is harmonising the background with the product…", async () => {
      const { svg } = await post<{ svg: string }>("/api/background/harmonize", {
        productCutout: s.productCutout!.url, background: s.chosenBackground, layout: s.layout, format: s.brief.format,
      });
      patch({ harmonizedBackground: svg });
      task.setBusy("Composing the poster…");
      const composedPoster = await composePoster({ background: svg, product: s.productCutout!, layout: s.layout!, width: w, height: h });
      patch({ harmonizedBackground: svg, composedPoster, finalPoster: undefined });
      next();
    });
  }

  const idx = viewRound < 0 ? s.bgRounds.length - 1 : viewRound;
  const round = s.bgRounds[idx];

  return (
    <div className="grid2 wide-left">
      <div className="stack">
        <Panel title="Background candidates" tag="r21 → r22 → r23">
          {!s.bgRounds.length && (
            <button className="primary" disabled={!!task.busy} onClick={() => generate(s.layout!, s.sketchStrokes, s.bgPrompt!)}>Generate backgrounds</button>
          )}
          <Status {...task} />
          {s.bgRounds.length > 1 && (
            <div className="seg rounds">{s.bgRounds.map((_, i) => (
              <button key={i} className={i === idx ? "on" : ""} onClick={() => setViewRound(i)}>Round {i + 1}</button>
            ))}</div>
          )}
          {round && (
            <>
              <p className="hint">{round.generated} generated, {round.backgrounds.length} passed validation. Click one to choose it.</p>
              <div className="gallery">
                {round.backgrounds.map((svg, i) => (
                  <button key={i} className={`bgthumb ${s.chosenBackground === svg ? "chosen" : ""}`} style={{ aspectRatio: `${w} / ${h}` }}
                    onClick={() => patch({
                      chosenBackground: svg, harmonizedBackground: undefined, composedPoster: undefined,
                      // picking from an earlier round reverts to the layout/sketch/prompt that background was made for
                      layout: round.layout, sketch: round.sketch, sketchStrokes: round.sketchStrokes, bgPrompt: round.bgPrompt,
                    })}>
                    <img src={svgToDataUrl(svg)} alt={`background ${i + 1}`} />
                    <LayoutGhost layout={round.layout} />
                  </button>
                ))}
              </div>
              <details><summary>Prompt used in this round</summary><p className="prompt">{round.bgPrompt}</p></details>
            </>
          )}
          {s.chosenBackground && (
            <div className="row">
              <button className="primary" disabled={!!task.busy} onClick={harmonizeAndCompose}>Harmonise & compose poster →</button>
            </div>
          )}
        </Panel>
      </div>

      {s.bgRounds.length > 0 && (
        <Panel title="Revise & regenerate" tag="Process 4 · r17_3 · r18_2 · r20_2">
          {draft ? (
            <>
              <LayoutSketchEditor width={w} height={h} layout={draft.layout} onLayout={(layout) => setDraft({ ...draft, layout })}
                strokes={draft.strokes} onStrokes={(strokes) => setDraft({ ...draft, strokes })} productUrl={s.productCutout.url} />
              <label>Background prompt<textarea rows={7} value={draft.bgPrompt} onChange={(e) => setDraft({ ...draft, bgPrompt: e.target.value })} /></label>
              <div className="row">
                <button onClick={() => setDraft(undefined)}>Cancel</button>
                <button className="primary" disabled={!!task.busy || draft.bgPrompt.trim().length < 5} onClick={() => generate(draft.layout, draft.strokes, draft.bgPrompt)}>Regenerate</button>
              </div>
            </>
          ) : (
            <>
              <p className="hint">Not quite right? Adjust the layout, the sketch or the prompt and generate another round. Earlier rounds stay available.</p>
              <button onClick={() => setDraft({ layout: s.layout!, strokes: s.sketchStrokes, bgPrompt: s.bgPrompt! })}>Edit layout, sketch & prompt…</button>
            </>
          )}
        </Panel>
      )}
    </div>
  );
}

function LayoutGhost({ layout }: { layout: Layout }) {
  return (
    <svg className="ghost" viewBox="0 0 1 1" preserveAspectRatio="none">
      {layout.boxes.map((b) => <rect key={b.id} x={b.x} y={b.y} width={b.w} height={b.h} />)}
    </svg>
  );
}
