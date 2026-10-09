// Process 6: scrollbar (markers) -> [human select] navigation_target -> [tool translate] focused_page
import { useEffect, useState, type RefObject } from 'react';
import type { ScrollMarker } from '../types';

interface Props {
  markers: ScrollMarker[];
  scrollRef: RefObject<HTMLDivElement | null>;
  onNavigate: (m: ScrollMarker) => void;
  onTrack: (fraction: number) => void;
  /** Changes when the document content changes, so the thumb re-measures. */
  contentKey: string;
}

export function AnnotationScrollbar({ markers, scrollRef, onNavigate, onTrack, contentKey }: Props) {
  const [thumb, setThumb] = useState({ top: 0, height: 1 });

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const update = () => {
      const h = el.scrollHeight || 1;
      setThumb({ top: el.scrollTop / h, height: el.clientHeight / h });
    };
    update();
    el.addEventListener('scroll', update);
    const ro = new ResizeObserver(update);
    ro.observe(el);
    if (el.firstElementChild) ro.observe(el.firstElementChild);
    return () => { el.removeEventListener('scroll', update); ro.disconnect(); };
  }, [scrollRef, contentKey]);

  return (
    <div
      className="annot-scrollbar"
      onClick={(e) => {
        const r = e.currentTarget.getBoundingClientRect();
        onTrack((e.clientY - r.top) / r.height);
      }}
    >
      <div className="thumb" style={{ top: `${thumb.top * 100}%`, height: `${thumb.height * 100}%` }} />
      {markers.map((m) => (
        <button
          key={`${m.kind}_${m.id}`}
          className={`marker marker-${m.kind}`}
          style={{ top: `${m.position * 100}%` }}
          title={m.label}
          aria-label={m.label}
          onClick={(e) => { e.stopPropagation(); onNavigate(m); }}
        />
      ))}
    </div>
  );
}
