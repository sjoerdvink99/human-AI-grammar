// Renders text (artifact language) with its states (label categorical) attached to each segment.
import { Candidate, OTHER, Segment } from '../../shared/types.ts';
import { stateSequence } from '../../shared/graph.ts';
import { stateColor } from '../colors.ts';

export function SegmentedText({ segments, vocab }: { segments: Segment[]; vocab: string[] }) {
  return (
    <span className="segtext">
      {segments.map((s, i) =>
        s.state === OTHER ? (
          <span key={i} className="seg other" title="other">{s.text}</span>
        ) : (
          <span key={i} className="seg" style={{ borderColor: stateColor(s.state, vocab) }} title={s.state}>
            {s.text}
            <sub style={{ color: stateColor(s.state, vocab) }}>{s.state}</sub>
          </span>
        ),
      )}
    </span>
  );
}

export function StatePath({ states, vocab }: { states: string[]; vocab: string[] }) {
  return (
    <span className="statepath">
      {states.map((s, i) => (
        <span key={i} className="chip" style={{ background: stateColor(s, vocab) }}>{s}</span>
      ))}
    </span>
  );
}

export function CandidateView({ c, vocab }: { c: Candidate; vocab: string[] }) {
  return (
    <div className="candidate">
      <SegmentedText segments={c.segments} vocab={vocab} />
      <div className="meta">
        <StatePath states={stateSequence(c.segments)} vocab={vocab} />
        {!c.valid && <span className="bad" title={c.problems.join('\n')}>⚠ violates constraints: {c.problems.slice(0, 2).join('; ')}</span>}
      </div>
    </div>
  );
}
