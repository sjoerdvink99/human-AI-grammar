// Inspect supporting information: the original page, with its summary and the linked excerpt highlighted.
import { useEffect, useRef } from 'react';
import { useSpace } from '../App';
import { Prose } from './common';

export default function PageReader({ pageId, excerpt, onClose }: { pageId: string; excerpt?: string; onClose: () => void }) {
  const { space } = useSpace();
  const page = space.pages.find((p) => p.id === pageId);
  const markRef = useRef<HTMLElement>(null);
  useEffect(() => { markRef.current?.scrollIntoView({ block: 'center' }); }, [pageId, excerpt]);
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose]);
  if (!page) return null;

  const idx = excerpt ? page.text.indexOf(excerpt.slice(0, 200)) : -1;
  const end = idx >= 0 ? idx + excerpt!.length : -1;

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <h2>{page.title}</h2>
          <button className="ghost" onClick={onClose}>✕</button>
        </div>
        {page.summary && (
          <div className="card summary-box">
            <div className="sidebar-label">AI summary</div>
            <Prose text={page.summary} />
          </div>
        )}
        {excerpt && idx < 0 && (
          <div className="card quote"><div className="sidebar-label">Linked passage</div>{excerpt}</div>
        )}
        <div className="page-text">
          {idx >= 0 ? (
            <>
              {page.text.slice(0, idx)}
              <mark ref={markRef}>{page.text.slice(idx, end)}</mark>
              {page.text.slice(end)}
            </>
          ) : page.text}
        </div>
      </div>
    </div>
  );
}
