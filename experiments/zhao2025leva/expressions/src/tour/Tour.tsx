// Process 1: system_spec -> [model generate]~ tour_steps -> [human select] tour_start -> [tool_3 execute] tutorial
import { useEffect, useLayoutEffect, useState } from 'react';
import { useStore } from '../state/store';
import { post } from '../api';
import type { TourStep } from '../types';

export function Tour({ onClose }: { onClose: () => void }) {
  const { system_spec } = useStore();
  const [steps, setSteps] = useState<TourStep[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [start, setStart] = useState(0); // tour_start
  const [running, setRunning] = useState<number | null>(null);

  const generate = async () => {
    setSteps(null);
    setError(null);
    try {
      const { tour_steps } = await post<{ tour_steps: TourStep[] }>('/api/tour', { system_spec });
      // only keep steps whose target exists in the running UI
      setSteps(tour_steps.filter((s) => document.getElementById(s.targetId)));
      setStart(0);
    } catch (e) {
      setError((e as Error).message);
    }
  };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { generate(); }, []);

  if (running !== null && steps) return <TourRunner steps={steps} index={running} setIndex={setRunning} onClose={onClose} />;

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <h2>Guided tour</h2>
        {!steps && !error && <p className="loading"><span className="spinner" /> Generating a tour from the system specification…</p>}
        {error && <p className="error">{error} <button onClick={generate}>Retry</button></p>}
        {steps && (
          <>
            <p className="muted">Choose where to start:</p>
            <ol className="tour-steps">
              {steps.map((s, i) => (
                <li key={i}>
                  <label><input type="radio" name="tour_start" checked={start === i} onChange={() => setStart(i)} /> <strong>{s.title}</strong> <span className="muted">({s.targetId})</span></label>
                </li>
              ))}
            </ol>
            <div className="row">
              <button className="primary" onClick={() => setRunning(start)}>Start tour</button>
              <button onClick={generate}>↻ Regenerate</button>
              <button onClick={onClose}>Close</button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

/** tool_3 execute: spotlight overlay that walks through the steps */
function TourRunner({ steps, index, setIndex, onClose }: { steps: TourStep[]; index: number; setIndex: (i: number) => void; onClose: () => void }) {
  const step = steps[index];
  const [rect, setRect] = useState<DOMRect | null>(null);
  useLayoutEffect(() => {
    const el = document.getElementById(step.targetId);
    el?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    const update = () => setRect(el?.getBoundingClientRect() ?? null);
    update();
    const t = setTimeout(update, 350);
    window.addEventListener('resize', update);
    return () => { clearTimeout(t); window.removeEventListener('resize', update); };
  }, [step]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      if (e.key === 'ArrowRight' && index < steps.length - 1) setIndex(index + 1);
      if (e.key === 'ArrowLeft' && index > 0) setIndex(index - 1);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [index, steps.length, setIndex, onClose]);

  const pad = 6;
  const pop: React.CSSProperties = rect
    ? rect.bottom + 180 < window.innerHeight
      ? { top: rect.bottom + 12, left: Math.min(Math.max(12, rect.left), window.innerWidth - 360) }
      : { top: Math.max(12, rect.top - 180), left: Math.min(Math.max(12, rect.left), window.innerWidth - 360) }
    : { top: '40%', left: '40%' };
  return (
    <div className="tour-layer">
      {rect && <div className="spotlight" style={{ top: rect.top - pad, left: rect.left - pad, width: rect.width + pad * 2, height: rect.height + pad * 2 }} />}
      <div className="tour-pop" style={pop}>
        <div className="muted">Step {index + 1} of {steps.length}</div>
        <h4>{step.title}</h4>
        <p>{step.body}</p>
        <div className="row">
          <button disabled={index === 0} onClick={() => setIndex(index - 1)}>Back</button>
          {index < steps.length - 1 ? <button className="primary" onClick={() => setIndex(index + 1)}>Next</button> : <button className="primary" onClick={onClose}>Finish</button>}
          <button onClick={onClose}>Exit</button>
        </div>
      </div>
    </div>
  );
}
