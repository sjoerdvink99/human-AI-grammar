// scene (artifact spatial): a 16:9 stage with a background and positioned avatars/props.
// Editable (drag to move = human compose / modify) or read-only (runtime stage with speaker highlight).
import { useRef, useState } from 'react';
import type { Placement, Scene } from '../../shared/types.ts';
import { avatarById, contentById, svgUrl } from '../assets.ts';

interface Props {
  scene: Scene;
  editable?: boolean;
  selectedUid?: string | null;
  onSelect?: (uid: string | null) => void;
  onMove?: (uid: string, x: number, y: number) => void;
  /** Called once when a drag ends: one human modify (scene_n -> scene_n+1). */
  onMoveEnd?: (uid: string) => void;
  onDropItem?: (itemId: string, kind: Placement['kind'], x: number, y: number) => void;
  speakingId?: string | null;
  bubble?: { avatarId: string; text: string } | null;
  names?: Record<string, string>;
}

export default function SceneView({ scene, editable, selectedUid, onSelect, onMove, onMoveEnd, onDropItem, speakingId, bubble, names }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<string | null>(null);
  const bg = scene.backgroundId ? contentById(scene.backgroundId) : null;

  const toFrac = (clientX: number, clientY: number) => {
    const r = ref.current!.getBoundingClientRect();
    return { x: Math.min(1, Math.max(0, (clientX - r.left) / r.width)), y: Math.min(1, Math.max(0, (clientY - r.top) / r.height)) };
  };

  const sorted = [...scene.placements].sort((a, b) => a.y - b.y);
  return (
    <div
      ref={ref}
      className={`stage ${editable ? 'editable' : ''}`}
      style={{ backgroundImage: bg ? `url("${svgUrl(bg.svg)}")` : undefined }}
      onPointerMove={(e) => {
        if (!drag || !editable) return;
        const { x, y } = toFrac(e.clientX, e.clientY);
        onMove?.(drag, x, y);
      }}
      onPointerUp={() => {
        if (drag) onMoveEnd?.(drag);
        setDrag(null);
      }}
      onPointerLeave={() => {
        if (drag) onMoveEnd?.(drag);
        setDrag(null);
      }}
      onPointerDown={(e) => {
        if (e.target === ref.current) onSelect?.(null);
      }}
      onDragOver={(e) => editable && e.preventDefault()}
      onDrop={(e) => {
        if (!editable) return;
        e.preventDefault();
        const data = e.dataTransfer.getData('text/x-item');
        if (!data) return;
        const { itemId, kind } = JSON.parse(data);
        const { x, y } = toFrac(e.clientX, e.clientY);
        onDropItem?.(itemId, kind, x, y);
      }}
    >
      {!bg && <div className="stage-empty">{editable ? 'Choose a background and drag selected avatars and props here' : 'No background'}</div>}
      {sorted.map((p) => {
        const item = p.kind === 'avatar' ? avatarById(p.itemId) : contentById(p.itemId);
        if (!item) return null;
        const size = (p.kind === 'avatar' ? 14 : 14) * p.scale;
        const speaking = speakingId === p.itemId;
        return (
          <div
            key={p.uid}
            className={`placed ${p.kind} ${selectedUid === p.uid ? 'selected' : ''} ${speaking ? 'speaking' : ''}`}
            style={{ left: `${p.x * 100}%`, top: `${p.y * 100}%`, width: `${size}%` }}
            onPointerDown={(e) => {
              if (!editable) return;
              e.stopPropagation();
              (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
              onSelect?.(p.uid);
              setDrag(p.uid);
            }}
          >
            <img src={svgUrl(item.svg)} alt={item.name} draggable={false} />
            {p.kind === 'avatar' && <span className="nametag">{names?.[p.itemId] ?? item.name}</span>}
            {bubble && bubble.avatarId === p.itemId && <div className="bubble">{bubble.text}</div>}
          </div>
        );
      })}
    </div>
  );
}
