// Editor for r2 (artifact spatial): drag on the image to draw a box; click × to remove one.
import { useRef, useState } from "react";
import type { Annotation, CollectionImage } from "../types.ts";

interface Props {
  image: CollectionImage;
  annotations: Annotation[];
  onAdd: (a: Annotation) => void;
  onRemove: (id: string) => void;
}

export function AnnotationCanvas({ image, annotations, onAdd, onRemove }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<{ x0: number; y0: number; x1: number; y1: number } | null>(null);

  const pos = (e: React.PointerEvent) => {
    const r = ref.current!.getBoundingClientRect();
    return {
      x: Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)),
      y: Math.min(1, Math.max(0, (e.clientY - r.top) / r.height)),
    };
  };

  const mine = annotations.filter((a) => a.imageId === image.id);
  const box = drag && {
    x: Math.min(drag.x0, drag.x1),
    y: Math.min(drag.y0, drag.y1),
    w: Math.abs(drag.x1 - drag.x0),
    h: Math.abs(drag.y1 - drag.y0),
  };

  return (
    <div
      ref={ref}
      className="annot"
      onPointerDown={(e) => {
        if ((e.target as HTMLElement).dataset.remove) return;
        const p = pos(e);
        (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
        setDrag({ x0: p.x, y0: p.y, x1: p.x, y1: p.y });
      }}
      onPointerMove={(e) => drag && setDrag({ ...drag, x1: pos(e).x, y1: pos(e).y })}
      onPointerUp={() => {
        if (box && box.w > 0.01 && box.h > 0.01) {
          onAdd({ id: `ann_${crypto.randomUUID().slice(0, 8)}`, imageId: image.id, ...box });
        }
        setDrag(null);
      }}
    >
      <img src={image.src} alt={image.name} draggable={false} />
      {mine.map((a) => (
        <div key={a.id} className="box" style={pct(a)}>
          <button data-remove="1" title="Remove box" onClick={() => onRemove(a.id)}>
            ×
          </button>
        </div>
      ))}
      {box && <div className="box drawing" style={pct(box)} />}
    </div>
  );
}

const pct = (b: { x: number; y: number; w: number; h: number }) => ({
  left: `${b.x * 100}%`,
  top: `${b.y * 100}%`,
  width: `${b.w * 100}%`,
  height: `${b.h * 100}%`,
});
