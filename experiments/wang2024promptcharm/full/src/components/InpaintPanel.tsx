// Process 8: inpainting_mask is brushed on the image; inpainting_prompt is optional (human specify).

interface Props {
  brushSize: number;
  setBrushSize: (n: number) => void;
  maskSize: number;
  onClear: () => void;
  inpaintingPrompt: string;
  setInpaintingPrompt: (s: string) => void;
  onInpaint: () => void;
  busy: boolean;
}

export function InpaintPanel(p: Props) {
  return (
    <div className="inpaint-panel">
      <div className="row">
        <label className="label">Brush</label>
        <input type="range" min={10} max={120} value={p.brushSize} onChange={(e) => p.setBrushSize(Number(e.target.value))} />
        <span className="muted">{p.brushSize}px</span>
        <button className="small" onClick={p.onClear} disabled={!p.maskSize}>Clear mask</button>
      </div>
      <input
        type="text"
        placeholder="Optional: what should appear in the brushed region? (empty = remove it)"
        value={p.inpaintingPrompt}
        onChange={(e) => p.setInpaintingPrompt(e.target.value)}
      />
      <button className="primary" disabled={p.busy || !p.maskSize} onClick={p.onInpaint}>
        {p.maskSize ? "Inpaint masked region" : "Brush over the region to change"}
      </button>
    </div>
  );
}
