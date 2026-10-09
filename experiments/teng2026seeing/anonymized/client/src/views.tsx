// Views for each representation, keyed by the design identifier.
import type { DetectedObject, Point, Referent } from '../../shared/types.ts';
import type { Round, StepKey } from './pipeline.ts';

/** r1 frame + r3* points (click to add) + r5* objects + r7 referent, drawn together. */
export function FrameView({
  frame,
  points,
  objects,
  referent,
  onPoint,
}: {
  frame: string;
  points: Point[];
  objects?: DetectedObject[];
  referent?: Referent;
  onPoint?: (p: Point) => void;
}) {
  return (
    <div
      className={`frame ${onPoint ? 'pointable' : ''}`}
      onClick={(e) => {
        if (!onPoint) return;
        const rect = (e.currentTarget as HTMLDivElement).getBoundingClientRect();
        onPoint({ x: (e.clientX - rect.left) / rect.width, y: (e.clientY - rect.top) / rect.height, t: Date.now() });
      }}
    >
      <img src={frame} alt="captured frame (r1)" draggable={false} />
      {objects?.map((o) => (
        <div
          key={o.id}
          className={`box ${referent?.objectId === o.id ? 'referent' : ''}`}
          style={{ left: `${o.box.x * 100}%`, top: `${o.box.y * 100}%`, width: `${o.box.w * 100}%`, height: `${o.box.h * 100}%` }}
          title={o.description}
        >
          <span>{o.label}</span>
        </div>
      ))}
      {points.map((p, i) => (
        <div key={p.t} className="point" style={{ left: `${p.x * 100}%`, top: `${p.y * 100}%` }}>
          {i + 1}
        </div>
      ))}
    </div>
  );
}

function Bars({ items }: { items: { label: string; value: number }[] }) {
  const max = Math.max(...items.map((i) => i.value), 1e-9);
  return (
    <div className="bars">
      {items.map((i) => (
        <div className="bar-row" key={i.label}>
          <span className="bar-label">{i.label}</span>
          <span className="bar-track">
            <span className="bar-fill" style={{ width: `${(i.value / max) * 100}%` }} />
          </span>
          <span className="bar-value">{i.value.toFixed(2)}</span>
        </div>
      ))}
    </div>
  );
}

/** Compact rendering of what each step produced, shown in its timeline card. */
export function StepOutput({ k, r }: { k: StepKey; r: Round }) {
  switch (k) {
    case 'model_1 extract':
      return r.objects ? (
        <ul className="chips">
          {r.objects.map((o) => (
            <li key={o.id} title={o.description} className={r.referent?.objectId === o.id ? 'on' : ''}>
              {o.label}
            </li>
          ))}
          {r.objects.length === 0 && <li>no objects found</li>}
        </ul>
      ) : null;
    case 'tool_1 translate':
      return r.transcript !== undefined ? <p className="quote">{r.transcript || <em>(no speech)</em>}</p> : null;
    case 'tool_2 select':
      return r.referent ? (
        <p>
          {r.referent.label ? (
            <>
              <b>{r.referent.label}</b> <small>({r.referent.method}, point #{(r.referent.pointIndex ?? 0) + 1})</small>
            </>
          ) : (
            <em>nothing pointed at</em>
          )}
        </p>
      ) : null;
    case 'model_2 extract':
      return r.intent ? (
        <dl className="fields">
          <dt>goal</dt>
          <dd>{r.intent.goal}</dd>
          <dt>question</dt>
          <dd>{r.intent.question}</dd>
          <dt>about</dt>
          <dd>{r.intent.referentLabel ?? '—'}</dd>
          <dt>type</dt>
          <dd>{r.intent.taskType}</dd>
          <dt>keywords</dt>
          <dd>{r.intent.keywords.join(', ')}</dd>
        </dl>
      ) : null;
    case 'model_3 translate':
      if (!r.queryVector) return null;
      {
        const items = r.queryVector.vocabulary
          .map((label, i) => ({ label, value: r.queryVector!.values[i] }))
          .filter((i) => i.value > 0)
          .sort((a, b) => b.value - a.value)
          .slice(0, 10);
        return (
          <>
            <small>
              {items.length} of {r.queryVector.vocabulary.length} dimensions active
            </small>
            <Bars items={items} />
          </>
        );
      }
    case 'tool_3 match':
      return r.retrieved ? (
        r.retrieved.matches.length ? (
          <Bars items={r.retrieved.matches.map((m) => ({ label: m.title, value: m.score }))} />
        ) : (
          <em>no knowledge matched</em>
        )
      ) : null;
    case 'model_2 compose':
      return r.plan ? <PlanView plan={r.plan} current={r.currentStep?.stepId} /> : null;
    case 'model_2 select':
      return r.currentStep ? (
        <p>
          Step {r.currentStep.index + 1}: <small>{r.currentStep.reason}</small>
        </p>
      ) : null;
    case 'model_2 generate':
      return r.guidance ? <p className="quote">“{r.guidance}”</p> : null;
    case 'model_4 translate':
      return r.speech ? (
        r.speech.dataUrl ? <audio controls src={r.speech.dataUrl} /> : <small>Server TTS unavailable; browser voice used.</small>
      ) : null;
    case 'tool_4 translate':
      return r.card ? <img className="thumb" src={r.card} alt="instruction card (r15)" /> : null;
    case 'human act':
      return r.attempt ? (
        <div className="row">
          <img className="thumb small" src={r.attempt.frame} alt="attempt (r16)" />
          <small>{r.attempt.note}</small>
        </div>
      ) : null;
    case 'model_2 evaluate':
      return r.verdict ? <VerdictView v={r.verdict} /> : null;
    case 'model_2 modify':
      return r.modification ? <p>{r.modification.summary}</p> : null;
  }
}

export function PlanView({ plan, current }: { plan: NonNullable<Round['plan']>; current?: string }) {
  return (
    <div className="plan">
      <b>{plan.goal}</b>
      <ol>
        {plan.steps.map((s) => (
          <li key={s.id} className={`status-${s.id === current ? 'current' : s.status}`}>
            <span className="status">{s.status}</span> {s.instruction}
            {s.targetLabel && <small> · {s.targetLabel}</small>}
          </li>
        ))}
      </ol>
      {plan.sources.length > 0 && <small>Sources: {plan.sources.join(', ')}</small>}
    </div>
  );
}

export function VerdictView({ v }: { v: NonNullable<Round['verdict']> }) {
  return (
    <div className={`verdict ${v.success ? 'ok' : 'bad'}`}>
      <b>{v.success ? '✓ Looks done' : '✗ Not yet'}</b> <small>confidence {Math.round(v.confidence * 100)}%</small>
      <p>{v.feedback}</p>
      <small>Observed: {v.observed}</small>
    </div>
  );
}
