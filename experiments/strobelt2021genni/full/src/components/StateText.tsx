import { STATES, stateById, type StateId } from '../../shared/states.ts';
import type { Segment } from '../../shared/types.ts';

export const stateColor = (id: StateId) => stateById(id)?.color ?? '#999';

/** Text with its control states: each phrase is tinted by state and tagged with the state id. */
export function StateText({ segments }: { segments: Segment[] }) {
  return (
    <p className="state-text">
      {segments.map((s, i) => (
        <span
          key={i}
          className="seg"
          style={{ background: stateColor(s.state) + '33', borderBottomColor: stateColor(s.state) }}
          title={`state ${s.state}: ${stateById(s.state)?.hint ?? 'unknown'}`}
        >
          {s.text}
          <sub style={{ color: stateColor(s.state) }}>{s.state}</sub>
        </span>
      ))}
    </p>
  );
}

/** Per-word states grouped into segments. */
export function wordsToSegments(tokens: string[], states: StateId[]): Segment[] {
  const out: Segment[] = [];
  tokens.forEach((t, i) => {
    const last = out[out.length - 1];
    if (last && last.state === states[i]) last.text += ' ' + t;
    else out.push({ text: t, state: states[i] });
  });
  return out;
}

export function StateChip({ id }: { id: StateId }) {
  return (
    <span className="chip" style={{ background: stateColor(id) }} title={stateById(id)?.hint}>
      {id}
    </span>
  );
}

export function StateSeq({ states }: { states: StateId[] }) {
  return (
    <span className="seq">
      {states.map((s, i) => (
        <StateChip key={i} id={s} />
      ))}
    </span>
  );
}

export function Legend() {
  return (
    <div className="legend">
      {STATES.map((s) => (
        <div key={s.id}>
          <StateChip id={s.id} /> {s.hint}
        </div>
      ))}
    </div>
  );
}
