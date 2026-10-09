// (sketch_1: artifact visual) + (mandala_1: artifact visual): the digital paper.
// The sketch layer holds the drawn lines; the mandala is the paint layer under it, composited.
// [human modify] happens here: drawing lines, filling and brushing colour.
import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState } from "react";
import type { CaptureSourceHandle } from "../pipeline";

const S = 512;
const C = S / 2;
type Tool = "line" | "circle" | "fill" | "brush" | "erase";

interface Props {
  color: string;
  onColorChange: (c: string) => void;
  swatches: string[];
}

export const Paper = forwardRef<CaptureSourceHandle, Props>(function Paper({ color, onColorChange, swatches }, ref) {
  const sketchRef = useRef<HTMLCanvasElement>(null);
  const paintRef = useRef<HTMLCanvasElement>(null);
  const [tool, setTool] = useState<Tool>("fill");
  const [sym, setSym] = useState(8);
  const [mirror, setMirror] = useState(true);
  const [width, setWidth] = useState(3);
  const undo = useRef<[ImageData, ImageData][]>([]);
  const drag = useRef<{ x: number; y: number; base?: ImageData } | null>(null);

  const ctx = (c: React.RefObject<HTMLCanvasElement>) => c.current!.getContext("2d", { willReadFrequently: true })!;

  const pushUndo = () => {
    undo.current.push([ctx(sketchRef).getImageData(0, 0, S, S), ctx(paintRef).getImageData(0, 0, S, S)]);
    if (undo.current.length > 30) undo.current.shift();
  };
  const doUndo = () => {
    const u = undo.current.pop();
    if (!u) return;
    ctx(sketchRef).putImageData(u[0], 0, 0);
    ctx(paintRef).putImageData(u[1], 0, 0);
  };

  const drawTemplate = useCallback(() => {
    const g = ctx(sketchRef);
    g.clearRect(0, 0, S, S);
    ctx(paintRef).clearRect(0, 0, S, S);
    drawMandalaTemplate(g, sym, Math.random());
  }, [sym]);

  useEffect(() => {
    drawMandalaTemplate(ctx(sketchRef), 8, 0.42);
  }, []);

  useImperativeHandle(ref, () => ({
    // [tool_1 translate] for the paper source: composite paper + paint + lines
    snapshot() {
      const out = document.createElement("canvas");
      out.width = out.height = S;
      const g = out.getContext("2d")!;
      g.fillStyle = "#ffffff";
      g.fillRect(0, 0, S, S);
      g.drawImage(paintRef.current!, 0, 0);
      g.drawImage(sketchRef.current!, 0, 0);
      return out.toDataURL("image/png");
    },
  }));

  const pos = (e: React.PointerEvent) => {
    const r = sketchRef.current!.getBoundingClientRect();
    return { x: ((e.clientX - r.left) / r.width) * S, y: ((e.clientY - r.top) / r.height) * S };
  };

  // symmetric copies of a point around the centre
  const copies = (x: number, y: number) => {
    const pts: [number, number][] = [];
    const dx = x - C, dy = y - C;
    for (let k = 0; k < sym; k++) {
      const a = (2 * Math.PI * k) / sym;
      const ca = Math.cos(a), sa = Math.sin(a);
      pts.push([C + dx * ca - dy * sa, C + dx * sa + dy * ca]);
      if (mirror) pts.push([C + dx * ca + dy * sa, C + dx * sa - dy * ca]);
    }
    return pts;
  };

  const onDown = (e: React.PointerEvent) => {
    const p = pos(e);
    pushUndo();
    if (tool === "fill") {
      floodFill(ctx(sketchRef), ctx(paintRef), Math.floor(p.x), Math.floor(p.y), color);
      return;
    }
    (e.target as Element).setPointerCapture(e.pointerId);
    drag.current = { ...p, base: tool === "circle" ? ctx(sketchRef).getImageData(0, 0, S, S) : undefined };
    if (tool === "brush" || tool === "erase") stroke(p, p);
  };

  const stroke = (a: { x: number; y: number }, b: { x: number; y: number }) => {
    const isSketch = tool === "line";
    const g = ctx(isSketch ? sketchRef : paintRef);
    g.lineCap = "round";
    g.lineWidth = isSketch ? width : 14;
    g.strokeStyle = isSketch ? "#111" : color;
    g.globalCompositeOperation = tool === "erase" ? "destination-out" : "source-over";
    const ca = isSketch ? copies(a.x, a.y) : [[a.x, a.y]];
    const cb = isSketch ? copies(b.x, b.y) : [[b.x, b.y]];
    ca.forEach((pa, i) => {
      g.beginPath();
      g.moveTo(pa[0], pa[1]);
      g.lineTo(cb[i][0], cb[i][1]);
      g.stroke();
    });
    g.globalCompositeOperation = "source-over";
  };

  const onMove = (e: React.PointerEvent) => {
    if (!drag.current) return;
    const p = pos(e);
    if (tool === "circle") {
      const g = ctx(sketchRef);
      g.putImageData(drag.current.base!, 0, 0);
      g.lineWidth = width;
      g.strokeStyle = "#111";
      g.beginPath();
      g.arc(C, C, Math.hypot(p.x - C, p.y - C), 0, 2 * Math.PI);
      g.stroke();
      return;
    }
    stroke(drag.current, p);
    drag.current = { x: p.x, y: p.y };
  };

  const onUp = () => {
    drag.current = null;
  };

  const tools: [Tool, string][] = [
    ["fill", "Fill"],
    ["brush", "Brush"],
    ["erase", "Erase paint"],
    ["line", "Draw lines"],
    ["circle", "Circle"],
  ];

  return (
    <div className="paper">
      <div className="toolbar">
        {tools.map(([t, label]) => (
          <button key={t} className={tool === t ? "on" : ""} onClick={() => setTool(t)}>
            {label}
          </button>
        ))}
        <input type="color" value={color} onChange={(e) => onColorChange(e.target.value)} title="Paint colour" />
        <button onClick={doUndo} title="Undo">↶</button>
      </div>
      <div className="toolbar small">
        <label>
          Symmetry <input type="number" min={1} max={24} value={sym} onChange={(e) => setSym(Math.max(1, +e.target.value))} />
        </label>
        <label>
          <input type="checkbox" checked={mirror} onChange={(e) => setMirror(e.target.checked)} /> mirror
        </label>
        <label>
          Line <input type="range" min={1} max={8} value={width} onChange={(e) => setWidth(+e.target.value)} />
        </label>
        <button onClick={() => { pushUndo(); drawTemplate(); }}>New template</button>
        <button onClick={() => { pushUndo(); ctx(paintRef).clearRect(0, 0, S, S); }}>Clear paint</button>
        <button onClick={() => { pushUndo(); ctx(sketchRef).clearRect(0, 0, S, S); ctx(paintRef).clearRect(0, 0, S, S); }}>Blank</button>
      </div>
      {swatches.length > 0 && (
        <div className="toolbar small">
          <span className="muted">Suggested:</span>
          {swatches.map((s) => (
            <button key={s} className={"swatch" + (s === color ? " on" : "")} style={{ background: s }} title={s}
              onClick={() => { onColorChange(s); setTool("fill"); }} />
          ))}
        </div>
      )}
      <div className="canvas-stack">
        <canvas ref={paintRef} width={S} height={S} />
        <canvas ref={sketchRef} width={S} height={S} onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp}
          style={{ cursor: tool === "fill" ? "cell" : "crosshair" }} />
      </div>
    </div>
  );
});

function hexRgb(h: string): [number, number, number] {
  const n = parseInt(h.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** Fill the region enclosed by sketch lines on the paint layer. */
function floodFill(sk: CanvasRenderingContext2D, pt: CanvasRenderingContext2D, x0: number, y0: number, hex: string) {
  const lines = sk.getImageData(0, 0, S, S).data;
  const paint = pt.getImageData(0, 0, S, S);
  const d = paint.data;
  const wall = (i: number) => lines[i * 4 + 3] > 90;
  if (x0 < 0 || y0 < 0 || x0 >= S || y0 >= S || wall(y0 * S + x0)) return;
  const [r, g, b] = hexRgb(hex);
  const seen = new Uint8Array(S * S);
  const stack = [y0 * S + x0];
  seen[y0 * S + x0] = 1;
  const filled: number[] = [];
  while (stack.length) {
    const i = stack.pop()!;
    filled.push(i);
    const x = i % S, y = (i / S) | 0;
    const nb = [x > 0 ? i - 1 : -1, x < S - 1 ? i + 1 : -1, y > 0 ? i - S : -1, y < S - 1 ? i + S : -1];
    for (const j of nb) if (j >= 0 && !seen[j] && !wall(j)) { seen[j] = 1; stack.push(j); }
  }
  const set = (i: number) => { d[i * 4] = r; d[i * 4 + 1] = g; d[i * 4 + 2] = b; d[i * 4 + 3] = 255; };
  for (const i of filled) {
    set(i);
    // bleed 2px under the lines so no white seam remains
    const x = i % S, y = (i / S) | 0;
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
      const xx = x + dx, yy = y + dy;
      if (xx >= 0 && yy >= 0 && xx < S && yy < S && wall(yy * S + xx)) set(yy * S + xx);
    }
  }
  pt.putImageData(paint, 0, 0);
}

/** A random symmetric mandala outline (the starting sketch). */
function drawMandalaTemplate(g: CanvasRenderingContext2D, n: number, seed: number) {
  let s = Math.floor(seed * 1e9) || 1;
  const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  const radii = [28, 70, 115, 160, 205, 240];
  g.lineWidth = 3;
  g.strokeStyle = "#111";
  g.lineCap = "round";
  const P = (r: number, a: number): [number, number] => [C + r * Math.cos(a), C + r * Math.sin(a)];
  for (const r of radii) {
    g.beginPath();
    g.arc(C, C, r, 0, 2 * Math.PI);
    g.stroke();
  }
  const step = (2 * Math.PI) / n;
  for (let band = 0; band < radii.length - 1; band++) {
    const r0 = radii[band], r1 = radii[band + 1];
    const kind = band === 0 ? 0 : Math.floor(rnd() * 3);
    const off = rnd() < 0.5 ? 0 : step / 2;
    for (let k = 0; k < n; k++) {
      const a = k * step + off;
      g.beginPath();
      if (kind === 0) {
        // spokes
        g.moveTo(...P(r0, a));
        g.lineTo(...P(r1, a));
      } else if (kind === 1) {
        // petals
        g.moveTo(...P(r0, a));
        g.quadraticCurveTo(...P(r1 * 1.08, a + step / 2), ...P(r0, a + step));
      } else {
        // diamonds
        const rm = (r0 + r1) / 2;
        g.moveTo(...P(r0, a + step / 2));
        g.lineTo(...P(rm, a + step / 2 - step * 0.3));
        g.lineTo(...P(r1, a + step / 2));
        g.lineTo(...P(rm, a + step / 2 + step * 0.3));
        g.closePath();
        g.moveTo(...P(r0, a));
        g.lineTo(...P(r1, a));
      }
      g.stroke();
    }
  }
}
