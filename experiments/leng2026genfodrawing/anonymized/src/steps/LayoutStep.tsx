// Stage 4 — P1.14 model_2 generate (r17_1), P1.15 human modify (r17_2), P1.16 human generate (r18),
// P1.17 human specify (r19), P1.18 model_2 compose (r20).
import { post } from "../api.ts";
import { Panel, Status, useTask } from "../components.tsx";
import { LayoutSketchEditor, renderSketch } from "../LayoutSketchEditor.tsx";
import { StyleSpec, formatSize, type Layout } from "../../shared/schemas.ts";
import type { StepProps } from "../state.ts";

const STYLES = StyleSpec.shape.style.options;

export function LayoutStep({ s, patch, next }: StepProps) {
  const task = useTask();
  if (!s.headline || !s.copyLines || !s.productCutout) return <p className="hint">Select copy first.</p>;
  const { w, h } = formatSize(s.brief.format);
  const st = s.styleSpec;

  async function proposeLayout() {
    await task.run("model_2 is proposing a layout…", async () => {
      const layout = await post<Layout>("/api/layout", {
        productCutout: s.productCutout!.url, productAspect: s.productCutout!.w / s.productCutout!.h,
        format: s.brief.format, headline: s.headline, copyLines: s.copyLines,
      });
      patch({ layoutModel: layout, layout, bgPrompt: undefined });
    });
  }

  async function composePrompt() {
    if (!s.layout) return;
    const sketch = renderSketch(s.layout, s.sketchStrokes, w, h);
    patch({ sketch });
    await task.run("model_2 is composing the background prompt…", async () => {
      const { prompt } = await post<{ prompt: string }>("/api/background/prompt", {
        productCutout: s.productCutout!.url, headline: s.headline, copyLines: s.copyLines, layout: s.layout, sketch, styleSpec: st,
      });
      patch({ sketch, bgPrompt: prompt });
    });
  }

  return (
    <div className="grid2 wide-left">
      <Panel title="Layout & sketch" tag="r17 · r18">
        {s.layout ? (
          <>
            <LayoutSketchEditor width={w} height={h} layout={s.layout} onLayout={(layout) => patch({ layout })}
              strokes={s.sketchStrokes} onStrokes={(sketchStrokes) => patch({ sketchStrokes })} productUrl={s.productCutout.url} />
            <div className="row">
              <button disabled={!!task.busy} onClick={proposeLayout}>Propose another layout</button>
              {s.layoutModel && s.layout !== s.layoutModel && <button onClick={() => patch({ layout: s.layoutModel })}>Reset to model layout</button>}
            </div>
          </>
        ) : (
          <button className="primary" disabled={!!task.busy} onClick={proposeLayout}>Propose layout</button>
        )}
        <Status {...task} />
      </Panel>

      <div className="stack">
        <Panel title="Visual style" tag="r19">
          <div className="field" role="group" aria-label="Style">Style<div className="seg">{STYLES.map((x) => <button key={x} className={st.style === x ? "on" : ""} onClick={() => patch({ styleSpec: { ...st, style: x } })}>{x}</button>)}</div></div>
          <label>Mood<input value={st.mood} placeholder={s.concept?.mood} onChange={(e) => patch({ styleSpec: { ...st, mood: e.target.value } })} /></label>
          <label>Colours<input value={st.colors} placeholder={s.concept?.palette.join(" ")} onChange={(e) => patch({ styleSpec: { ...st, colors: e.target.value } })} /></label>
          <label>Avoid<input value={st.avoid} onChange={(e) => patch({ styleSpec: { ...st, avoid: e.target.value } })} /></label>
          <button className="primary" disabled={!s.layout || !!task.busy} onClick={composePrompt}>{s.bgPrompt ? "Recompose prompt" : "Compose background prompt"}</button>
        </Panel>
        {s.bgPrompt && (
          <Panel title="Background prompt" tag="r20">
            <p className="prompt">{s.bgPrompt}</p>
            <p className="hint">You can edit it, the layout and the sketch between generation rounds.</p>
            <button className="primary" onClick={next}>Continue to backgrounds →</button>
          </Panel>
        )}
      </div>
    </div>
  );
}
