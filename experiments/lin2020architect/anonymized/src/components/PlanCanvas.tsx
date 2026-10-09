// Main view of the room: r1 (rendered plan) with r4 footprints, r7 selection and r8 placement drawn on top.
import { useEffect, useRef } from 'react';
import type { Asset, Footprint, Layout, Placement, Point } from '../types';
import { drawRoom } from '../tools/render';
import { itemCorners } from '../tools/geometry';
import { svgUrl } from '../catalog';

interface Props {
  layout: Layout;
  assets: Asset[];
  footprints: Footprint[];
  showFootprints: boolean;
  selectedItemId: string | null;
  ghost: { asset: Asset; placement: Placement; valid: boolean } | null;
  maxWidth: number;
  maxHeight: number;
  onPointer: (kind: 'down' | 'move' | 'up' | 'leave', p: Point, e: React.PointerEvent) => void;
}

export default function PlanCanvas(p: Props) {
  const base = useRef<HTMLCanvasElement>(null);
  const over = useRef<HTMLCanvasElement>(null);
  const ghostImg = useRef<{ id: string; img: HTMLImageElement } | null>(null);
  const scale = Math.min(p.maxWidth / p.layout.room.width, p.maxHeight / p.layout.room.depth);
  const W = Math.round(p.layout.room.width * scale), H = Math.round(p.layout.room.depth * scale);

  useEffect(() => {
    const c = base.current!;
    const ctx = c.getContext('2d')!;
    ctx.clearRect(0, 0, c.width, c.height);
    drawRoom(ctx, p.layout, p.assets, scale);
  }, [p.layout, p.assets, scale]);

  useEffect(() => {
    const c = over.current!;
    const ctx = c.getContext('2d')!;
    ctx.clearRect(0, 0, c.width, c.height);
    const poly = (pts: Point[]) => { ctx.beginPath(); pts.forEach((q, i) => (i ? ctx.lineTo(q.x * scale, q.y * scale) : ctx.moveTo(q.x * scale, q.y * scale))); ctx.closePath(); };
    if (p.showFootprints) {
      ctx.setLineDash([5, 4]);
      ctx.lineWidth = 1.5;
      for (const f of p.footprints) {
        ctx.strokeStyle = f.category === 'rug' ? '#7a7aff' : '#1d6fd6';
        poly(f.corners); ctx.stroke();
        ctx.fillStyle = '#1d6fd6';
        ctx.font = '11px system-ui';
        ctx.fillText(f.category, f.bbox.x * scale + 3, f.bbox.y * scale + 12);
      }
      ctx.setLineDash([]);
    }
    const sel = p.footprints.find((f) => f.itemId === p.selectedItemId);
    if (sel && !p.ghost) {
      ctx.strokeStyle = '#ff7a00'; ctx.lineWidth = 3; poly(sel.corners); ctx.stroke();
    }
    if (p.ghost) {
      const { asset, placement, valid } = p.ghost;
      const draw = (img: HTMLImageElement) => {
        ctx.save();
        ctx.globalAlpha = 0.65;
        ctx.translate(placement.x * scale, placement.y * scale);
        ctx.rotate((placement.rotation * Math.PI) / 180);
        ctx.drawImage(img, (-asset.width / 2 - 2) * scale, (-asset.depth / 2 - 2) * scale, (asset.width + 4) * scale, (asset.depth + 4) * scale);
        ctx.restore();
        ctx.strokeStyle = valid ? '#19a35b' : '#d63a3a'; ctx.lineWidth = 2;
        poly(itemCorners({ id: '', assetId: '', ...placement }, asset)); ctx.stroke();
      };
      if (ghostImg.current?.id === asset.id) draw(ghostImg.current.img);
      else {
        const img = new Image();
        img.onload = () => { ghostImg.current = { id: asset.id, img }; draw(img); };
        img.src = svgUrl(asset.svg);
      }
    }
  }, [p.footprints, p.showFootprints, p.selectedItemId, p.ghost, scale]);

  const toCm = (e: React.PointerEvent): Point => {
    const r = over.current!.getBoundingClientRect();
    return { x: (e.clientX - r.left) / scale, y: (e.clientY - r.top) / scale };
  };

  return (
    <div className="plan" style={{ width: W, height: H }}>
      <canvas ref={base} width={W} height={H} />
      <canvas
        ref={over} width={W} height={H}
        onPointerDown={(e) => { (e.target as Element).setPointerCapture(e.pointerId); p.onPointer('down', toCm(e), e); }}
        onPointerMove={(e) => p.onPointer('move', toCm(e), e)}
        onPointerUp={(e) => p.onPointer('up', toCm(e), e)}
        onPointerLeave={(e) => p.onPointer('leave', toCm(e), e)}
      />
      <span className="compass">N ↑</span>
    </div>
  );
}
