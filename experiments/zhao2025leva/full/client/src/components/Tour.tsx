// Process 1: tour_steps* list with the analyst's tour_start choice, and tool_3 (tour guide) overlay → tutorial.
import { useEffect, useLayoutEffect, useState } from "react";
import type { TourStep } from "../../../shared/types.ts";

interface PanelProps {
  steps: TourStep[] | null;
  loading: boolean;
  error: string | null;
  onRegenerate: () => void;
  onStart: (index: number) => void; // [human select] tour_start
  onClose: () => void;
}

export function TourPanel({ steps, loading, error, onRegenerate, onStart, onClose }: PanelProps) {
  return (
    <div className="popover tour-panel">
      <div className="pop-head">
        <strong>Onboarding tour</strong>
        <button className="x" onClick={onClose} aria-label="close">×</button>
      </div>
      {loading && <div className="muted">Writing a tour from the system specification…</div>}
      {error && (
        <div className="error">
          {error} <button onClick={onRegenerate}>Retry</button>
        </div>
      )}
      {steps && (
        <>
          <ol className="tour-list">
            {steps.map((s, i) => (
              <li key={i}>
                <button className="link" onClick={() => onStart(i)} title="Start the tour at this step">
                  {s.title}
                </button>
                <span className="muted small"> · {s.target}</span>
              </li>
            ))}
          </ol>
          <div className="row">
            <button className="primary" onClick={() => onStart(0)}>
              Start tour
            </button>
            <button onClick={onRegenerate} disabled={loading}>
              Regenerate
            </button>
          </div>
        </>
      )}
    </div>
  );
}

interface OverlayProps {
  steps: TourStep[];
  index: number;
  setIndex: (i: number) => void;
  onClose: () => void;
}

/** tool_3: the interactive tour guide, spotlighting the target element of each step. */
export function TourOverlay({ steps, index, setIndex, onClose }: OverlayProps) {
  const step = steps[index];
  const [rect, setRect] = useState<DOMRect | null>(null);
  useLayoutEffect(() => {
    const el = document.querySelector(`[data-tour="${step.target}"]`);
    el?.scrollIntoView({ block: "nearest" });
    setRect(el ? el.getBoundingClientRect() : null);
  }, [step]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      if (e.key === "ArrowRight" && index < steps.length - 1) setIndex(index + 1);
      if (e.key === "ArrowLeft" && index > 0) setIndex(index - 1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [index, steps.length]);

  const pad = 6;
  const pop: React.CSSProperties = rect
    ? {
        top: Math.min(window.innerHeight - 220, rect.bottom + 12 > window.innerHeight - 200 ? Math.max(12, rect.top - 200) : rect.bottom + 12),
        left: Math.min(window.innerWidth - 360, Math.max(12, rect.left)),
      }
    : { top: "40%", left: "40%" };
  return (
    <div className="tour-overlay">
      {rect && (
        <div
          className="spotlight"
          style={{ top: rect.top - pad, left: rect.left - pad, width: rect.width + 2 * pad, height: rect.height + 2 * pad }}
        />
      )}
      <div className="tour-pop" style={pop}>
        <div className="muted small">
          Step {index + 1} of {steps.length}
        </div>
        <h4>{step.title}</h4>
        <p>{step.body}</p>
        <div className="row">
          <button onClick={() => setIndex(index - 1)} disabled={index === 0}>
            Back
          </button>
          {index < steps.length - 1 ? (
            <button className="primary" onClick={() => setIndex(index + 1)}>
              Next
            </button>
          ) : (
            <button className="primary" onClick={onClose}>
              Finish
            </button>
          )}
          <button className="link" onClick={onClose}>
            Skip
          </button>
        </div>
      </div>
    </div>
  );
}
