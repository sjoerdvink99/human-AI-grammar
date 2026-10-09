// [human select] in process 3: drag a rectangle directly on the image -> r9 (selection spatial).
import { useRef, useState } from 'react';
import type { ImageArtifact, Region } from '../../shared/types';
import { svgUrl } from '../api';

interface Props {
  image: ImageArtifact;
  region: Region | null;
  onChange: (r: Region | null) => void;
  disabled?: boolean;
}

export function RegionSelector({ image, region, onChange, disabled }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const [start, setStart] = useState<{ x: number; y: number } | null>(null);

  const toImage = (e: React.PointerEvent) => {
    const box = ref.current!.getBoundingClientRect();
    const clamp = (v: number, max: number) => Math.max(0, Math.min(max, v));
    return {
      x: clamp(((e.clientX - box.left) / box.width) * image.width, image.width),
      y: clamp(((e.clientY - box.top) / box.height) * image.height, image.height),
    };
  };

  const onDown = (e: React.PointerEvent) => {
    if (disabled) return;
    (e.target as Element).setPointerCapture(e.pointerId);
    const p = toImage(e);
    setStart(p);
    onChange({ x: p.x, y: p.y, width: 0, height: 0 });
  };
  const onMove = (e: React.PointerEvent) => {
    if (!start) return;
    const p = toImage(e);
    onChange({
      x: Math.min(p.x, start.x),
      y: Math.min(p.y, start.y),
      width: Math.abs(p.x - start.x),
      height: Math.abs(p.y - start.y),
    });
  };
  const onUp = () => {
    setStart(null);
    if (region && (region.width < 4 || region.height < 4)) onChange(null);
  };

  const pct = (v: number, of: number) => `${(v / of) * 100}%`;

  return (
    <div
      ref={ref}
      className={`region-selector${disabled ? ' disabled' : ''}`}
      style={{ aspectRatio: `${image.width} / ${image.height}` }}
      onPointerDown={onDown}
      onPointerMove={onMove}
      onPointerUp={onUp}
    >
      <img src={svgUrl(image.svg)} alt={image.title} draggable={false} />
      {region && region.width > 0 && (
        <div
          className="region-rect"
          style={{
            left: pct(region.x, image.width),
            top: pct(region.y, image.height),
            width: pct(region.width, image.width),
            height: pct(region.height, image.height),
          }}
        />
      )}
    </div>
  );
}
