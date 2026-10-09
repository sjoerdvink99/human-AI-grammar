// Processes 1–3 progress and generated-output review before committing to process 4.
import { useAppState, type TransformId, setState } from './store';
import { extractionComplete, maybeRunProcess3, runProcess1, runProcess2, startReview } from './pipeline';
import { formatTime } from './lib/transcript';

const LABELS: { id: TransformId; process: string; label: string }[] = [
  { id: 'P1.1', process: 'Process 1', label: 'model_1 extract — steps with start/end times (language model)' },
  { id: 'P1.2', process: 'Process 1', label: 'model_2 select — shot boundaries → thumbnail candidates' },
  { id: 'P2.1', process: 'Process 2', label: 'model_1 extract — objects, ingredients, tools, equipment' },
  { id: 'P2.2', process: 'Process 2', label: 'model_3 extract — locate objects in frames (bounding boxes)' },
  { id: 'P3.1', process: 'Process 3', label: 'tool_1 match — associate objects with steps' },
  { id: 'P3.2', process: 'Process 3', label: 'tool_2 compose — initial dependency graph' },
];

export function ExtractView() {
  const s = useAppState();
  const running = Object.values(s.status).some((x) => x?.status === 'running');
  const done = extractionComplete();
  const objName = new Map((s.objects_1 ?? []).map((o) => [o.id, o.name]));
  return (
    <main className="extract">
      <section className="card">
        <h2>AI extraction</h2>
        <ul className="pipeline">
          {LABELS.map(({ id, process, label }) => {
            const st = s.status[id];
            return (
              <li key={id} className={st?.status ?? 'idle'}>
                <span className="badge">{st?.status === 'running' ? <span className="spinner" /> : st?.status === 'done' ? '✓' : st?.status === 'error' ? '!' : '·'}</span>
                <span className="muted small">{process}</span> {label}
                {st?.status === 'running' && st.progress != null && st.progress > 0 && <progress value={st.progress} max={1} />}
                {st?.status === 'error' && <div className="error small">{st.error}</div>}
              </li>
            );
          })}
        </ul>
        <div className="row">
          <button onClick={() => runProcess1()} disabled={running}>↻ Regenerate steps</button>
          <button onClick={() => runProcess2()} disabled={running}>↻ Regenerate objects</button>
          {s.steps_1 && s.objects_1 && !s.dependencies_1 && <button onClick={() => maybeRunProcess3()} disabled={running}>Run matching & graph</button>}
          <button onClick={() => setState({ phase: 'upload' })} disabled={running}>← Back</button>
          <span className="spacer" />
          <button className="primary" disabled={!done || running} onClick={() => startReview()}>Review & complete tutorial →</button>
        </div>
      </section>
      <section className="card">
        <h3>Steps (steps_1)</h3>
        {!s.steps_1 ? <p className="muted">waiting for model_1…</p> : (
          <ol className="steps-preview">
            {s.steps_1.map((st) => (
              <li key={st.id}>
                <span className="ts">{formatTime(st.start)}–{formatTime(st.end)}</span> {st.description}
                <div className="thumbs-inline">
                  {(s.thumbnail_candidates_1?.[st.id] ?? []).map((k) => s.frames[k] && <img key={k} src={s.frames[k].dataUrl} alt="" />)}
                </div>
                {s.step_objects_1 && <div className="chips">{s.step_objects_1.find((x) => x.stepId === st.id)?.objectIds.map((id) => <span className="chip" key={id}>{objName.get(id)}</span>)}</div>}
              </li>
            ))}
          </ol>
        )}
      </section>
      <section className="card">
        <h3>Objects (objects_1)</h3>
        {!s.objects_1 ? <p className="muted">waiting for model_1…</p> : (
          <div className="chips">
            {s.objects_1.map((o) => {
              const found = s.object_regions_1 ? Object.values(s.object_regions_1[o.id] ?? {}).filter(Boolean).length : null;
              return <span className="chip" key={o.id}>{o.name}{found != null && <small className="muted"> · found in {found} frame{found === 1 ? '' : 's'}</small>}</span>;
            })}
          </div>
        )}
      </section>
    </main>
  );
}
