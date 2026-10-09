/**
 *  P6: [human specify] -> r11 (prompt)
 *  P7: render from canvas maps        (r3 -> r12..r15 -> r16_1)
 *  P9: render with prompt             (r3 + r11 -> r13_2 + r14_2 -> r16_3)
 *  P8: re-render the selected region  (r3 + r17 -> r18 -> r16_2)
 */
import type { Rect } from "../tools/raster";

interface Props {
  prompt: string;
  onPrompt: (s: string) => void;
  region: Rect | null;
  canvasEmpty: boolean;
  pending: number;
  onRenderMaps: () => void;
  onRenderPrompt: () => void;
  onRenderRegion: () => void;
  onClearRegion: () => void;
  onPickRegion: () => void;
}

export default function GeneratePanel(p: Props) {
  return (
    <section className="panel">
      <h2>Render</h2>
      <label className="field">
        <span>Prompt</span>
        <textarea
          value={p.prompt}
          onChange={(e) => p.onPrompt(e.target.value)}
          rows={3}
          placeholder="Describe what the collage should become, e.g. “a cosy watercolour harbour at sunset”"
        />
      </label>
      <div className="stack">
        <button className="primary" disabled={p.canvasEmpty} onClick={p.onRenderMaps} title="Decompose the canvas into edge, colour, composition and value maps and render from them">
          Render canvas
        </button>
        <button className="primary" disabled={p.canvasEmpty || !p.prompt.trim()} onClick={p.onRenderPrompt} title="Render from the prompt plus the canvas colour and composition maps">
          Render with prompt
        </button>
        <div className="row">
          <button disabled={p.canvasEmpty || !p.region} onClick={p.onRenderRegion} title="Re-render only the selected region of the canvas">
            Re-render region
          </button>
          {p.region ? (
            <button className="ghost" onClick={p.onClearRegion}>
              Clear region
            </button>
          ) : (
            <button className="ghost" onClick={p.onPickRegion}>
              Select region…
            </button>
          )}
        </div>
      </div>
      {p.canvasEmpty && <p className="hint">Add something to the canvas first.</p>}
      {p.pending > 0 && <p className="status">{p.pending} rendering{p.pending > 1 ? "s" : ""} in progress — this can take a minute.</p>}
    </section>
  );
}
