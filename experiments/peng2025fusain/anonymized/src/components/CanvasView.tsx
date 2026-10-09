/**
 * The main view, owning r3 (the collage canvas).
 *  P5  [human modify]   move / scale layers, colour brush, eraser
 *  P4  [human modify]   texture brush painting with r10
 *  P8  [human select]   region tool -> r17
 *  P10 [human modify]   editing after a rendering is brought back (r3_2 -> r3_3)
 */
import { useEffect, useRef, useState } from "react";
import { CANVAS_H, CANVAS_W, uid, type Action, type Canvas, type Layer } from "../state";
import { loadImage, makeCanvas, normRect, type Rect } from "../tools/raster";

export type Tool = "move" | "brush" | "texture" | "eraser" | "region";

interface Props {
  canvas: Canvas;
  selectedLayerId: string | null;
  dispatch: React.Dispatch<Action>;
  tool: Tool;
  color: string;
  size: number;
  /** r10 texture swatch */
  texture: string | null;
  /** r17 */
  region: Rect | null;
  onRegion: (r: Rect | null) => void;
}

type Drag =
  | { kind: "move"; layerId: string; start: Pt; orig: Layer }
  | { kind: "scale"; layerId: string; start: Pt; orig: Layer }
  | { kind: "stroke"; layerId: string; isNew: boolean; layer: Layer; bmp: ReturnType<typeof makeCanvas>; last: Pt }
  | { kind: "region"; start: Pt };

interface Pt {
  x: number;
  y: number;
}

const HANDLE = 10;

export default function CanvasView(p: Props) {
  const ref = useRef<HTMLCanvasElement>(null);
  const drag = useRef<Drag | null>(null);
  const [dragCanvas, setDragCanvas] = useState<Canvas | null>(null);
  const [live, setLive] = useState<{ id: string; bmp: HTMLCanvasElement; tick: number } | null>(null);
  const [regionDraft, setRegionDraft] = useState<Rect | null>(null);
  const shown = dragCanvas ?? p.canvas;
  const selected = shown.layers.find((l) => l.id === p.selectedLayerId) ?? null;

  // draw r3
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const off = makeCanvas(CANVAS_W, CANVAS_H);
      off.ctx.fillStyle = "#fff";
      off.ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);
      const layers = shown.layers.slice();
      if (live && !layers.some((l) => l.id === live.id) && drag.current?.kind === "stroke") layers.push(drag.current.layer);
      for (const l of layers) {
        if (!l.visible) continue;
        const src: CanvasImageSource = live?.id === l.id ? live.bmp : await loadImage(l.src).catch(() => null as never);
        if (!src) continue;
        off.ctx.globalAlpha = l.opacity;
        off.ctx.drawImage(src, l.x, l.y, l.w, l.h);
        off.ctx.globalAlpha = 1;
      }
      if (cancelled || !ref.current) return;
      ref.current.getContext("2d")!.drawImage(off.c, 0, 0);
    })();
    return () => {
      cancelled = true;
    };
  }, [shown, live]);

  const pt = (e: React.PointerEvent): Pt => {
    const r = ref.current!.getBoundingClientRect();
    return { x: ((e.clientX - r.left) / r.width) * CANVAS_W, y: ((e.clientY - r.top) / r.height) * CANVAS_H };
  };

  const hit = (q: Pt) =>
    [...p.canvas.layers].reverse().find((l) => l.visible && q.x >= l.x && q.x <= l.x + l.w && q.y >= l.y && q.y <= l.y + l.h) ?? null;

  async function beginStroke(q: Pt) {
    const sel = p.canvas.layers.find((l) => l.id === p.selectedLayerId);
    let layer: Layer;
    let isNew = false;
    if (p.tool === "eraser") {
      if (!sel) return;
      layer = sel;
    } else if (sel && sel.kind === "paint") {
      layer = sel;
    } else {
      isNew = true;
      const blank = makeCanvas(CANVAS_W, CANVAS_H);
      layer = {
        id: uid("layer"),
        kind: "paint",
        name: p.tool === "texture" ? "texture paint" : "paint",
        src: blank.c.toDataURL(),
        x: 0,
        y: 0,
        w: CANVAS_W,
        h: CANVAS_H,
        opacity: 1,
        visible: true,
      };
    }
    const img = await loadImage(layer.src);
    const bmp = makeCanvas(img.naturalWidth, img.naturalHeight);
    bmp.ctx.drawImage(img, 0, 0);
    const sx = img.naturalWidth / layer.w;
    bmp.ctx.lineCap = "round";
    bmp.ctx.lineJoin = "round";
    bmp.ctx.lineWidth = p.size * sx;
    if (p.tool === "eraser") bmp.ctx.globalCompositeOperation = "destination-out";
    if (p.tool === "texture" && p.texture) {
      const t = await loadImage(p.texture);
      bmp.ctx.strokeStyle = bmp.ctx.createPattern(t, "repeat")!;
    } else bmp.ctx.strokeStyle = p.color;
    drag.current = { kind: "stroke", layerId: layer.id, isNew, layer, bmp, last: q };
    strokeTo(q);
  }

  function strokeTo(q: Pt) {
    const d = drag.current;
    if (d?.kind !== "stroke") return;
    const { layer, bmp } = d;
    const sx = bmp.c.width / layer.w,
      sy = bmp.c.height / layer.h;
    bmp.ctx.beginPath();
    bmp.ctx.moveTo((d.last.x - layer.x) * sx, (d.last.y - layer.y) * sy);
    bmp.ctx.lineTo((q.x - layer.x) * sx + 0.01, (q.y - layer.y) * sy);
    bmp.ctx.stroke();
    d.last = q;
    setLive({ id: layer.id, bmp: bmp.c, tick: performance.now() });
  }

  const onDown = (e: React.PointerEvent) => {
    (e.target as Element).setPointerCapture(e.pointerId);
    const q = pt(e);
    if (p.tool === "move") {
      if (selected) {
        const hx = selected.x + selected.w,
          hy = selected.y + selected.h;
        if (Math.abs(q.x - hx) < HANDLE && Math.abs(q.y - hy) < HANDLE) {
          drag.current = { kind: "scale", layerId: selected.id, start: q, orig: selected };
          return;
        }
      }
      const l = hit(q);
      p.dispatch({ type: "selectLayer", id: l?.id ?? null });
      if (l) drag.current = { kind: "move", layerId: l.id, start: q, orig: l };
    } else if (p.tool === "region") {
      drag.current = { kind: "region", start: q };
      setRegionDraft({ ...q, w: 0, h: 0 });
    } else {
      if (p.tool === "texture" && !p.texture) return;
      void beginStroke(q);
    }
  };

  const onMove = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    const q = pt(e);
    if (d.kind === "move" || d.kind === "scale") {
      const dx = q.x - d.start.x,
        dy = q.y - d.start.y;
      let next: Layer;
      if (d.kind === "move") next = { ...d.orig, x: d.orig.x + dx, y: d.orig.y + dy };
      else {
        const ratio = d.orig.h / d.orig.w;
        const w = Math.max(8, d.orig.w + dx);
        next = { ...d.orig, w, h: e.shiftKey ? Math.max(8, d.orig.h + dy) : w * ratio };
      }
      setDragCanvas({ layers: p.canvas.layers.map((l) => (l.id === d.layerId ? next : l)) });
    } else if (d.kind === "stroke") strokeTo(q);
    else if (d.kind === "region") setRegionDraft(normRect(d.start, q));
  };

  const onUp = () => {
    const d = drag.current;
    drag.current = null;
    if (!d) return;
    if ((d.kind === "move" || d.kind === "scale") && dragCanvas) {
      p.dispatch({ type: "commitCanvas", canvas: dragCanvas });
      setDragCanvas(null);
    } else if (d.kind === "stroke") {
      const layer = { ...d.layer, src: d.bmp.c.toDataURL("image/png") };
      const layers = d.isNew ? [...p.canvas.layers, layer] : p.canvas.layers.map((l) => (l.id === layer.id ? layer : l));
      p.dispatch({ type: "commitCanvas", canvas: { layers }, select: layer.id });
      // keep the live bitmap until the committed image has loaded, to avoid flicker
      loadImage(layer.src).finally(() => setLive(null));
    } else if (d.kind === "region") {
      const r = regionDraft;
      setRegionDraft(null);
      p.onRegion(r && r.w >= 8 && r.h >= 8 ? r : null);
    }
  };

  const region = regionDraft ?? p.region;
  const cursor = p.tool === "move" ? "default" : p.tool === "region" ? "crosshair" : "cell";

  return (
    <div className="canvas-wrap">
      <canvas
        ref={ref}
        width={CANVAS_W}
        height={CANVAS_H}
        style={{ cursor }}
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={onUp}
      />
      <svg className="canvas-overlay" viewBox={`0 0 ${CANVAS_W} ${CANVAS_H}`}>
        {selected && p.tool === "move" && (
          <g>
            <rect x={selected.x} y={selected.y} width={selected.w} height={selected.h} className="sel-box" />
            <rect x={selected.x + selected.w - HANDLE / 2} y={selected.y + selected.h - HANDLE / 2} width={HANDLE} height={HANDLE} className="sel-handle" />
          </g>
        )}
        {region && <rect x={region.x} y={region.y} width={region.w} height={region.h} className="region-box" />}
      </svg>
    </div>
  );
}
