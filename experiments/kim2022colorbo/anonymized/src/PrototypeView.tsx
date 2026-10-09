// r14 — the executed prototype, with every earlier version kept for comparison.
import { HEIGHT, Prototype, WIDTH } from '../shared/types';
import { useEffect, useRef, useState } from 'react';

export function PrototypeView({ prototypes, shown, onShow }: { prototypes: Prototype[]; shown: number | null; onShow: (i: number) => void }) {
  const wrap = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(1);
  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setScale(Math.min(1, el.clientWidth / WIDTH)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const p = shown != null ? prototypes[shown] : null;
  return (
    <div className="proto">
      <div ref={wrap} className="proto-frame" style={{ height: HEIGHT * scale }}>
        {p ? (
          <iframe
            title="prototype"
            sandbox="allow-scripts"
            srcDoc={p.html}
            style={{ width: WIDTH, height: HEIGHT, transform: `scale(${scale})`, transformOrigin: 'top left' }}
          />
        ) : (
          <div className="empty">Press <b>Recognize</b> to run your sketch as a prototype.</div>
        )}
      </div>
      {p && (
        <div className="proto-bar">
          <span className="muted small">v{p.version} · {p.label}</span>
          <span className="grow" />
          <a className="btnlink" href={`data:text/html;charset=utf-8,${encodeURIComponent(p.html)}`} download={`prototype-v${p.version}.html`}>
            Download HTML
          </a>
        </div>
      )}
      {prototypes.length > 1 && (
        <ol className="history">
          {prototypes.map((q, i) => (
            <li key={i} className={i === shown ? 'on' : ''} onClick={() => onShow(i)}>
              v{q.version} <span className="muted">{q.label}</span>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
