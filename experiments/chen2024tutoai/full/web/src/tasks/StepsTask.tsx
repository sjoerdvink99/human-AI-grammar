// P4.1 [human modify]: steps_1 -> steps_2 (edit descriptions and start/end times)
import { setState, useAppState } from '../store';
import { currentTime, playRange } from '../player';
import { formatTime, segmentsIn } from '../lib/transcript';
import { newId } from '../review';
import type { Step } from '../types';

export function StepsTask() {
  const s = useAppState();
  const steps = s.steps_2 ?? [];
  const dur = s.video_1?.duration ?? 0;
  const original = new Map((s.steps_1 ?? []).map((x) => [x.id, x]));

  const update = (id: string, patch: Partial<Step>) =>
    setState({ steps_2: steps.map((x) => (x.id === id ? { ...x, ...patch } : x)) });
  const setTime = (id: string, field: 'start' | 'end', v: number) => {
    if (!Number.isFinite(v)) return;
    update(id, { [field]: Math.min(Math.max(0, Number(v.toFixed(1))), dur) });
  };
  const sorted = [...steps].sort((a, b) => a.start - b.start);

  return (
    <div>
      <p className="muted">Check each step against the video. Edit the wording, set start and end times (type them or use the player's current position), and add or delete steps.</p>
      {sorted.map((st, i) => {
        const o = original.get(st.id);
        const edited = !o || o.description !== st.description || o.start !== st.start || o.end !== st.end;
        const invalid = st.end <= st.start;
        return (
          <div key={st.id} className={'step-edit' + (edited ? ' edited' : '')}>
            <span className="n">{i + 1}</span>
            <div className="grow">
              <textarea rows={2} value={st.description} onChange={(e) => update(st.id, { description: e.target.value })} />
              <div className="row small">
                <label>start <input type="number" step={0.1} value={st.start} onChange={(e) => setTime(st.id, 'start', e.target.valueAsNumber)} /></label>
                <button className="tiny" onClick={() => setTime(st.id, 'start', currentTime())} title="set start to the player's current time">⇤ now</button>
                <label>end <input type="number" step={0.1} value={st.end} onChange={(e) => setTime(st.id, 'end', e.target.valueAsNumber)} /></label>
                <button className="tiny" onClick={() => setTime(st.id, 'end', currentTime())} title="set end to the player's current time">now ⇥</button>
                <span className="muted">{formatTime(st.start)}–{formatTime(st.end)}</span>
                <button className="tiny" onClick={() => playRange(st.start, st.end)}>▶ play</button>
                {o && edited && <button className="tiny link" onClick={() => update(st.id, o)}>revert</button>}
                <span className="spacer" />
                <button className="tiny danger" onClick={() => setState({ steps_2: steps.filter((x) => x.id !== st.id), step_objects_2: (s.step_objects_2 ?? []).filter((so) => so.stepId !== st.id) })}>delete</button>
              </div>
              {invalid && <div className="error small">End must be after start.</div>}
              <details className="small">
                <summary className="muted">transcript for this step</summary>
                {segmentsIn(s.transcript_1, st.start, st.end).map((seg, k) => <div key={k}><span className="ts">{formatTime(seg.start)}</span> {seg.text}</div>)}
              </details>
            </div>
          </div>
        );
      })}
      <button onClick={() => {
        const t = Number(currentTime().toFixed(1));
        const id = newId('s');
        setState({ steps_2: [...steps, { id, description: 'New step', start: t, end: Math.min(dur, t + 5) }], step_objects_2: [...(s.step_objects_2 ?? []), { stepId: id, objectIds: [] }] });
      }}>+ Add step at player position</button>
    </div>
  );
}
