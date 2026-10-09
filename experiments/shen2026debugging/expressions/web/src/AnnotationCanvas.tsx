// [human specify] annotation_*: instruction spatial — draw rectangles, freehand strokes or pins on a view.
import { useEffect, useRef, useState } from 'react';
import type { Annotation } from '../../shared/types';

export type Tool = 'rect' | 'path' | 'point';
export const ANNOTATION_COLOR = '#e0218a';

export function svgSize(svg: string): { width: number; height: number } {
  const w = /<svg[^>]*\swidth="([\d.]+)/.exec(svg);
  const h = /<svg[^>]*\sheight="([\d.]+)/.exec(svg);
  return { width: w ? Math.ceil(+w[1]) : 400, height: h ? Math.ceil(+h[1]) : 300 };
}

export function drawAnnotations(ctx: CanvasRenderingContext2D, anns: Annotation[]) {
  ctx.strokeStyle = ANNOTATION_COLOR;
  ctx.fillStyle = ANNOTATION_COLOR;
  ctx.lineWidth = 2.5;
  ctx.font = 'bold 12px system-ui, sans-serif';
  anns.forEach((a, i) => {
    const p = a.points;
    if (!p.length) return;
    ctx.beginPath();
    if (a.kind === 'rect' && p.length >= 2) {
      ctx.rect(p[0].x, p[0].y, p[1].x - p[0].x, p[1].y - p[0].y);
      ctx.stroke();
    } else if (a.kind === 'path') {
      ctx.moveTo(p[0].x, p[0].y);
      p.slice(1).forEach((q) => ctx.lineTo(q.x, q.y));
      ctx.stroke();
    } else {
      ctx.arc(p[0].x, p[0].y, 6, 0, Math.PI * 2);
      ctx.fill();
    }
    const tag = `${i + 1}${a.label ? ': ' + a.label : ''}`;
    ctx.fillText(tag, Math.min(...p.map((q) => q.x)) + 2, Math.max(10, Math.min(...p.map((q) => q.y)) - 4));
  });
}

/** Rasterise the view with annotations into a PNG data URL for the model. */
export async function annotatedPng(svg: string, anns: Annotation[]): Promise<{ dataUrl: string; width: number; height: number }> {
  const { width, height } = svgSize(svg);
  const img = new Image();
  const url = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
  await new Promise<void>((res, rej) => {
    img.onload = () => res();
    img.onerror = () => rej(new Error('could not rasterise view'));
    img.src = url;
  });
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(img, 0, 0, width, height);
  drawAnnotations(ctx, anns);
  return { dataUrl: canvas.toDataURL('image/png'), width, height };
}

export function AnnotationCanvas(props: {
  svg: string;
  annotations: Annotation[];
  onChange: (a: Annotation[]) => void;
  tool: Tool;
}) {
  const { width, height } = svgSize(props.svg);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [draft, setDraft] = useState<Annotation | null>(null);

  useEffect(() => {
    const ctx = canvas.current?.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, width, height);
    drawAnnotations(ctx, draft ? [...props.annotations, draft] : props.annotations);
  }, [props.annotations, draft, width, height]);

  const pos = (e: React.PointerEvent) => {
    const r = canvas.current!.getBoundingClientRect();
    return { x: ((e.clientX - r.left) * width) / r.width, y: ((e.clientY - r.top) * height) / r.height };
  };
  const finish = (a: Annotation) => {
    const label = window.prompt('Optional label for this annotation (e.g. "too crowded")') ?? '';
    props.onChange([...props.annotations, { ...a, label: label.trim() || undefined }]);
  };

  return (
    <div className="annotate" style={{ width, height }}>
      <div className="annotate-svg" dangerouslySetInnerHTML={{ __html: props.svg }} />
      <canvas
        ref={canvas}
        width={width}
        height={height}
        onPointerDown={(e) => {
          const p = pos(e);
          if (props.tool === 'point') return finish({ kind: 'point', points: [p] });
          e.currentTarget.setPointerCapture(e.pointerId);
          setDraft({ kind: props.tool, points: props.tool === 'rect' ? [p, p] : [p] });
        }}
        onPointerMove={(e) => {
          if (!draft) return;
          const p = pos(e);
          setDraft(draft.kind === 'rect' ? { ...draft, points: [draft.points[0], p] } : { ...draft, points: [...draft.points, p] });
        }}
        onPointerUp={() => {
          if (!draft) return;
          const d = draft;
          setDraft(null);
          const big = d.kind === 'rect' ? Math.abs(d.points[1].x - d.points[0].x) + Math.abs(d.points[1].y - d.points[0].y) > 6 : d.points.length > 2;
          if (big) finish(d);
        }}
      />
    </div>
  );
}
