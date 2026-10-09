import { useRef, useState } from 'react';
import type { Slide, SlideElement } from '../../../shared/types';
import OutputView from './OutputView';

// slide (artifact visual) — rendered 16:9; in editable mode supports [human modify]: drag, resize, edit text.
interface Props {
  slide: Slide;
  editable?: boolean;
  selectedEl?: string | null;
  onSelectEl?: (id: string | null) => void;
  onChangeEl?: (el: SlideElement) => void;
}

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

export default function SlideCanvas({ slide, editable, selectedEl, onSelectEl, onChangeEl }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const [editing, setEditing] = useState<string | null>(null);

  const startDrag = (e: React.PointerEvent, el: SlideElement, mode: 'move' | 'resize') => {
    if (!editable || editing === el.id || !ref.current) return;
    e.stopPropagation();
    e.preventDefault();
    onSelectEl?.(el.id);
    const rect = ref.current.getBoundingClientRect();
    const sx = e.clientX;
    const sy = e.clientY;
    const start = { ...el };
    const move = (ev: PointerEvent) => {
      const dx = ((ev.clientX - sx) / rect.width) * 100;
      const dy = ((ev.clientY - sy) / rect.height) * 100;
      if (mode === 'move') onChangeEl?.({ ...start, x: clamp(start.x + dx, 0, 100 - start.w), y: clamp(start.y + dy, 0, 100 - start.h) });
      else onChangeEl?.({ ...start, w: clamp(start.w + dx, 5, 100 - start.x), h: clamp(start.h + dy, 4, 100 - start.y) });
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  return (
    <div ref={ref} className={`slide-canvas ${editable ? 'editable' : ''}`} onPointerDown={() => editable && (onSelectEl?.(null), setEditing(null))}>
      {slide.elements.map((el) => (
        <div
          key={el.id}
          className={`slide-el el-${el.type} ${selectedEl === el.id ? 'sel' : ''} ${editing === el.id ? 'editing' : ''}`}
          style={{ left: `${el.x}%`, top: `${el.y}%`, width: `${el.w}%`, height: `${el.h}%` }}
          onPointerDown={(e) => startDrag(e, el, 'move')}
          onDoubleClick={() => editable && el.type !== 'output' && setEditing(el.id)}
        >
          {editing === el.id ? (
            <ElementEditor el={el} onChange={(x) => onChangeEl?.(x)} onDone={() => setEditing(null)} />
          ) : (
            <ElementView el={el} />
          )}
          {editable && selectedEl === el.id && editing !== el.id && (
            <div className="resize" onPointerDown={(e) => startDrag(e, el, 'resize')} title="Drag to resize" />
          )}
        </div>
      ))}
    </div>
  );
}

function ElementView({ el }: { el: SlideElement }) {
  switch (el.type) {
    case 'title':
      return <h1>{el.text}</h1>;
    case 'text':
      return <p>{el.text}</p>;
    case 'bullets':
      return (
        <ul>
          {el.bullets.map((b, i) => (
            <li key={i}>{b}</li>
          ))}
        </ul>
      );
    case 'output':
      return <OutputView output={el.output} compact />;
  }
}

function ElementEditor({ el, onChange, onDone }: { el: SlideElement; onChange: (el: SlideElement) => void; onDone: () => void }) {
  const value = el.type === 'bullets' ? el.bullets.join('\n') : el.type === 'output' ? '' : el.text;
  return (
    <textarea
      className="el-editor"
      autoFocus
      defaultValue={value}
      onPointerDown={(e) => e.stopPropagation()}
      placeholder={el.type === 'bullets' ? 'One bullet per line' : ''}
      onKeyDown={(e) => {
        if (e.key === 'Escape' || (e.key === 'Enter' && (e.metaKey || e.ctrlKey))) (e.target as HTMLTextAreaElement).blur();
      }}
      onBlur={(e) => {
        const v = e.target.value;
        if (el.type === 'bullets') onChange({ ...el, bullets: v.split('\n').map((s) => s.trim()).filter(Boolean) });
        else if (el.type === 'title' || el.type === 'text') onChange({ ...el, text: v });
        onDone();
      }}
    />
  );
}
