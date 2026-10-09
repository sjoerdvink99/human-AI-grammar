// Process 4: guided concept refinement — shows the recommendation, accept / skip (accepted_action), stop.
import { useState } from 'react';
import type { ConceptNode, GuideStep } from '../../../shared/types';

interface Props {
  step: GuideStep;
  busy: boolean;
  hierarchy: ConceptNode[];
  onAccept: () => void;
  onSkip: () => void;
  onStop: () => void;
}

export default function GuidedTour({ step, busy, hierarchy, onAccept, onSkip, onStop }: Props) {
  const [showQuality, setShowQuality] = useState(false);
  const rec = step.recommendation;
  const color = new Map(hierarchy.map((c) => [c.id, c.color]));
  const cohesion = step.qualitySummary.filter((q) => q.kind === 'concept' && q.metric === 'cohesion').sort((a, b) => a.value - b.value);
  const coherence = step.qualitySummary.filter((q) => q.kind === 'topic' && q.metric === 'coherence').sort((a, b) => a.value - b.value);
  return (
    <div className="tour-card" onClick={(e) => e.stopPropagation()}>
      <div className="tour-head">
        <strong>Guided tour</strong>
        <span className="muted">{rec ? `${step.remaining} suggestion${step.remaining === 1 ? '' : 's'} open` : ''}</span>
      </div>
      {rec ? (
        <>
          <div className="tour-title">
            <span className={`badge ${rec.edit.action}`}>{rec.edit.action}</span> {rec.title}
          </div>
          <div className="muted">{rec.reason}</div>
          <div className="severity" title={`priority ${rec.severity.toFixed(2)}`}>
            <span style={{ width: `${Math.min(100, rec.severity * 70)}%` }} />
          </div>
          <div className="tour-actions">
            <button className="primary" disabled={busy} onClick={onAccept}>
              Accept
            </button>
            <button disabled={busy} onClick={onSkip}>
              Skip
            </button>
            <button className="ghost" onClick={onStop}>
              Stop tour
            </button>
          </div>
        </>
      ) : (
        <>
          <div>No more suggestions — the concepts look consistent. Consider updating the projection and topic model.</div>
          <div className="tour-actions">
            <button className="ghost" onClick={onStop}>
              Close
            </button>
          </div>
        </>
      )}
      <button className="link" onClick={() => setShowQuality(!showQuality)}>
        {showQuality ? '▾' : '▸'} Monitored quality
      </button>
      {showQuality && (
        <div className="quality">
          <div className="q-col">
            <div className="muted">Concept cohesion</div>
            {cohesion.map((q) => (
              <div className="q-row" key={q.id}>
                <span className="dot" style={{ background: color.get(q.id) }} />
                <span className="q-label">{q.label}</span>
                <span className="q-bar">
                  <span style={{ width: `${Math.max(0, q.value) * 100}%` }} />
                </span>
                <span className="q-val">{q.value.toFixed(2)}</span>
              </div>
            ))}
          </div>
          <div className="q-col">
            <div className="muted">Topic coherence (NPMI)</div>
            {coherence.map((q) => (
              <div className="q-row" key={q.id}>
                <span className="q-label">{q.label}</span>
                <span className="q-bar">
                  <span style={{ width: `${((q.value + 1) / 2) * 100}%` }} />
                </span>
                <span className="q-val">{q.value.toFixed(2)}</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
