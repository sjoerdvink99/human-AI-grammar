// Stage 6 — shows r23 → r24 (model_5) and r25 (tool_2 compose); P1.24 human generate (r26 final poster).
import { useEffect, useRef, useState } from "react";
import { Panel } from "../components.tsx";
import { download, loadImage, svgToDataUrl } from "../lib/canvas.ts";
import { formatSize } from "../../shared/schemas.ts";
import type { StepProps } from "../state.ts";

type Mark =
  | { kind: "stroke"; color: string; size: number; points: { x: number; y: number }[] }
  | { kind: "text"; color: string; size: number; x: number; y: number; text: string };

export function FinishStep({ s, patch }: StepProps) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [marks, setMarks] = useState<Mark[]>([]);
  const [live, setLive] = useState<Mark | null>(null);
  const [tool, setTool] = useState<"pen" | "text">("pen");
  const [color, setColor] = useState("#ffffff");
  const [size, setSize] = useState(8);
  const [text, setText] = useState("NEW");
  const [base, setBase] = useState<HTMLImageElement>();
  const { w, h } = formatSize(s.brief.format);

  useEffect(() => { if (s.composedPoster) loadImage(s.composedPoster).then(setBase); setMarks([]); }, [s.composedPoster]);

  useEffect(() => {
    const c = canvas.current;
    if (!c || !base) return;
    const ctx = c.getContext("2d")!;
    ctx.drawImage(base, 0, 0, w, h);
    for (const m of [...marks, ...(live ? [live] : [])]) {
      if (m.kind === "stroke") {
        ctx.strokeStyle = m.color; ctx.lineWidth = m.size; ctx.lineCap = "round"; ctx.lineJoin = "round";
        ctx.beginPath(); m.points.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y))); ctx.stroke();
      } else {
        ctx.fillStyle = m.color; ctx.font = `800 ${m.size * 5}px "Helvetica Neue", Arial, sans-serif`;
        ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.fillText(m.text, m.x, m.y);
      }
    }
  }, [base, marks, live, w, h]);

  if (!s.composedPoster) return <p className="hint">Compose a poster first.</p>;

  const pos = (e: React.PointerEvent) => {
    const r = canvas.current!.getBoundingClientRect();
    return { x: ((e.clientX - r.left) / r.width) * w, y: ((e.clientY - r.top) / r.height) * h };
  };

  return (
    <div className="grid2 wide-left">
      <Panel title="Finish your poster" tag="r25 → r26">
        <div className="row toolbar">
          <div className="seg">
            <button className={tool === "pen" ? "on" : ""} onClick={() => setTool("pen")}>Draw</button>
            <button className={tool === "text" ? "on" : ""} onClick={() => setTool("text")}>Stamp text</button>
          </div>
          <input type="color" value={color} onChange={(e) => setColor(e.target.value)} />
          <input type="range" min={2} max={40} value={size} onChange={(e) => setSize(Number(e.target.value))} title="size" />
          {tool === "text" && <input className="short" value={text} onChange={(e) => setText(e.target.value)} />}
          <button disabled={!marks.length} onClick={() => setMarks(marks.slice(0, -1))}>Undo</button>
        </div>
        <canvas ref={canvas} width={w} height={h} className="finish"
          style={{ width: `min(100%, ${(600 * w) / h}px)` }}
          onPointerDown={(e) => {
            const p = pos(e);
            if (tool === "text") { if (text.trim()) setMarks([...marks, { kind: "text", color, size, x: p.x, y: p.y, text }]); return; }
            canvas.current!.setPointerCapture(e.pointerId);
            setLive({ kind: "stroke", color, size, points: [p] });
          }}
          onPointerMove={(e) => { if (live?.kind === "stroke") setLive({ ...live, points: [...live.points, pos(e)] }); }}
          onPointerUp={() => { if (live) setMarks([...marks, live]); setLive(null); }}
        />
        <div className="row">
          <button className="primary" onClick={() => {
            const url = canvas.current!.toDataURL("image/png");
            patch({ finalPoster: url });
            download(url, `${s.brief.productName || "poster"}.png`.replace(/\s+/g, "-"));
          }}>Finish & export PNG</button>
        </div>
        {s.finalPoster && <p className="hint">Final poster exported (r26).</p>}
      </Panel>
      <div className="stack">
        <Panel title="Background harmonisation" tag="r23 → r24">
          <div className="pair">
            {s.chosenBackground && <figure><img src={svgToDataUrl(s.chosenBackground)} alt="chosen" /><figcaption>chosen</figcaption></figure>}
            {s.harmonizedBackground && <figure><img src={svgToDataUrl(s.harmonizedBackground)} alt="harmonised" /><figcaption>harmonised</figcaption></figure>}
          </div>
        </Panel>
        <Panel title="Composed poster" tag="r25">
          <img className="poster" src={s.composedPoster} alt="composed poster" />
          <button onClick={() => download(s.composedPoster!, "composed.png")}>Download composed version</button>
        </Panel>
      </div>
    </div>
  );
}
