// Process 2: intervention overlay (typing task + explanations) with optional feedback and leave/continue.
// Process 3: "See more" on an explanation (detail_request) reveals explanation_details.
import { useState } from 'react';
import { appById } from '../../../shared/apps.ts';
import type { Feedback, Intervention } from '../../../shared/types.ts';

interface Props {
  intervention: Intervention;
  onFinish: (feedback: Feedback | null, response: 'leave' | 'continue') => void;
}

export function InterventionOverlay({ intervention, onFinish }: Props) {
  const [feedback, setFeedback] = useState<Feedback | null>(null); // feedback_1
  const [typed, setTyped] = useState('');
  const [detailRequest, setDetailRequest] = useState<string | null>(null); // detail_request_1
  const app = appById(intervention.appId);
  const task = intervention.typingTask;
  const done = typed === task;

  return (
    <div className="intervention" role="dialog" aria-label="Overuse intervention">
      <div className="iv-title">Pause for a moment</div>
      <div className="iv-sub">
        Your model thinks you may be overusing <b>{app?.name}</b> ({Math.round(intervention.prediction.probability * 100)}% likely).
      </div>

      <div className="iv-section-title">Why</div>
      <ul className="iv-explanations">
        {intervention.explanations.length === 0 && <li className="muted">No single factor stood out.</li>}
        {intervention.explanations.map((e) => (
          <li key={e.category}>
            <div className="iv-exp-head">
              <span className="iv-exp-cat">{e.title}</span>
              <span className="iv-bar" style={{ width: `${Math.min(100, e.contribution * 40)}%` }} />
            </div>
            <div>{e.text}</div>
            <button className="link" onClick={() => setDetailRequest(detailRequest === e.category ? null : e.category)}>
              {detailRequest === e.category ? 'See less' : 'See more'}
            </button>
            {detailRequest === e.category && (
              <ul className="iv-details">
                {e.details.map((d, i) => <li key={i}>{d}</li>)}
              </ul>
            )}
          </li>
        ))}
      </ul>

      <div className="iv-section-title">Is this overuse? <span className="muted">(optional)</span></div>
      <div className="btn-row">
        <button className={`btn toggle ${feedback === 'agree' ? 'on' : ''}`} onClick={() => setFeedback(feedback === 'agree' ? null : 'agree')}>Agree</button>
        <button className={`btn toggle ${feedback === 'disagree' ? 'on' : ''}`} onClick={() => setFeedback(feedback === 'disagree' ? null : 'disagree')}>Disagree</button>
      </div>

      <div className="iv-section-title">To continue, type these 12 digits</div>
      <div className="iv-digits">{task.replace(/(\d{4})(?=\d)/g, '$1 ')}</div>
      <input
        className="iv-input"
        inputMode="numeric"
        value={typed}
        maxLength={12}
        onChange={(e) => setTyped(e.target.value.replace(/\D/g, '').slice(0, 12))}
        onPaste={(e) => e.preventDefault()}
        placeholder="____ ____ ____"
        aria-label="Typing task"
      />
      <div className="btn-row">
        <button className="btn ok" onClick={() => onFinish(feedback, 'leave')}>Leave {app?.name}</button>
        <button className="btn" disabled={!done} onClick={() => onFinish(feedback, 'continue')}>Continue</button>
      </div>
    </div>
  );
}
