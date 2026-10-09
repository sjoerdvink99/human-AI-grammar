import { useState } from "react";
import { Blend, Format, FORMATS } from "../../shared/types.ts";
import type { ExportedFile } from "../exportImage.ts";

/** Process 2 controls: brush for [human generate], blend sliders for [human specify] (r6). */
export function PaintPanel(props: {
  color: string;
  size: number;
  blend: Blend;
  hasStrokes: boolean;
  busy: boolean;
  composite: string | null;
  onColor: (c: string) => void;
  onSize: (n: number) => void;
  onBlend: (b: Blend) => void;
  onClear: () => void;
  onRefit: () => void;
}) {
  const { color, size, blend, hasStrokes, busy, composite } = props;
  return (
    <div className="panel">
      <h3>Paint &amp; refit</h3>
      <p className="hint">Paint on the render (r5), set how the strokes blend (r6), then refit the parameters to the composite.</p>
      <div className="row">
        <label>Brush</label>
        <input type="color" value={color} onChange={(e) => props.onColor(e.target.value)} />
        <input type="range" min={2} max={40} value={size} onChange={(e) => props.onSize(+e.target.value)} />
        <span className="num">{size}px</span>
        <button onClick={props.onClear} disabled={!hasStrokes || busy}>Clear</button>
      </div>
      <fieldset>
        <legend>r6 · blend</legend>
        <div className="row">
          <label>Opacity</label>
          <input type="range" min={0.1} max={1} step={0.05} value={blend.opacity} onChange={(e) => props.onBlend({ ...blend, opacity: +e.target.value })} />
          <span className="num">{blend.opacity.toFixed(2)}</span>
        </div>
        <div className="row">
          <label>Scale</label>
          <input type="range" min={0.25} max={2} step={0.05} value={blend.scale} onChange={(e) => props.onBlend({ ...blend, scale: +e.target.value })} />
          <span className="num">{blend.scale.toFixed(2)}×</span>
        </div>
      </fieldset>
      <button className="primary" disabled={!hasStrokes || busy} onClick={props.onRefit}>Compose &amp; refit</button>
      {composite && (
        <div className="composite">
          <small>r7 · composite sent to training</small>
          <img src={composite} alt="composite" />
        </div>
      )}
    </div>
  );
}

/** Process 3 controls: region is modified on the stage; budget slider is [human specify] (r8). */
export function RefinePanel(props: {
  budget: number;
  changed: boolean;
  busy: boolean;
  onBudget: (n: number) => void;
  onReset: () => void;
  onRefocus: () => void;
}) {
  return (
    <div className="panel">
      <h3>Refocus &amp; refine</h3>
      <p className="hint">Drag the region on the render to move it, drag a corner to resize, or drag outside it to draw a new one (r2). Choose the primitive budget (r8).</p>
      <fieldset>
        <legend>r8 · budget</legend>
        <div className="row">
          <label>Primitives</label>
          <input type="range" min={4} max={120} value={props.budget} onChange={(e) => props.onBudget(+e.target.value)} />
          <span className="num">{props.budget}</span>
        </div>
      </fieldset>
      <div className="row">
        <button onClick={props.onReset} disabled={!props.changed || props.busy}>Reset region</button>
        <button className="primary" disabled={props.busy} onClick={props.onRefocus}>Refocus</button>
      </div>
    </div>
  );
}

/** Process 4: [human select] a format (r9), [tool execute] the export (r10). */
export function ExportPanel(props: { onExport: (f: Format) => Promise<ExportedFile> }) {
  const [format, setFormat] = useState<Format>("png");
  const [file, setFile] = useState<ExportedFile | null>(null);
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="panel">
      <h3>Export</h3>
      <div className="segmented">
        {FORMATS.map((f) => (
          <button key={f} className={f === format ? "on" : ""} onClick={() => setFormat(f)}>
            {f.toUpperCase()}
          </button>
        ))}
      </div>
      <button
        className="primary"
        onClick={async () => {
          setError(null);
          try {
            if (file) URL.revokeObjectURL(file.url);
            setFile(await props.onExport(format));
          } catch (e) {
            setError((e as Error).message);
          }
        }}
      >
        Export {format.toUpperCase()}
      </button>
      {error && <div className="error">{error}</div>}
      {file && (
        <div className="composite">
          <small>r10 · {file.filename} · {(file.blob.size / 1024).toFixed(1)} KB</small>
          <img src={file.url} alt="export" />
          <a className="button" href={file.url} download={file.filename}>Download</a>
        </div>
      )}
    </div>
  );
}
