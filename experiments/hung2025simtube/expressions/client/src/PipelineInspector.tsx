import { fmtTime, media, type Project, type Run } from './api.ts';

/** Shows every intermediate representation of process 1 so the creator can see how the comments came about. */
export function PipelineInspector({ project, run }: { project: Project; run: Run }) {
  const personas = new Map((run.personas_snapshot ?? []).map((p) => [p.id, p]));
  const selected = new Set((run.selected_personas ?? []).map((p) => p.id));
  const scores = [...(run.persona_scores ?? [])].sort((a, b) => b.score - a.score);
  const max = Math.max(0.0001, ...scores.map((s) => s.score));

  return (
    <details className="inspector card">
      <summary>How the viewers were simulated</summary>

      <ol className="stage-list">
        {run.stages.map((s) => (
          <li key={s.id} className={s.status}>
            <span className="dot" /> {s.label} <code className="muted small">{s.actor}</code>
            {s.startedAt && s.finishedAt && <span className="muted small"> · {((+new Date(s.finishedAt) - +new Date(s.startedAt)) / 1000).toFixed(1)} s</span>}
            {s.error && <div className="error small">{s.error}</div>}
          </li>
        ))}
      </ol>

      {run.panel_dialogues && (
        <section>
          <h4>Panels: frame + dialogue → caption</h4>
          <div className="panels">
            {run.panel_dialogues.map((p, i) => (
              <figure key={p.index} className="panel">
                <img src={media(project.id, p.frame.file)} alt={`frame at ${fmtTime(p.frame.time)}`} />
                <figcaption>
                  <div className="muted small">{fmtTime(p.start)}–{fmtTime(p.end)}</div>
                  {p.dialogue && <div className="dialogue">“{p.dialogue}”</div>}
                  {run.captions?.[i] && <div className="caption">{run.captions[i]}</div>}
                </figcaption>
              </figure>
            ))}
          </div>
        </section>
      )}

      {run.transcript && (
        <section>
          <h4>Transcript <span className="muted small">({run.transcript.engine})</span></h4>
          {run.transcript.note && <p className="muted small">{run.transcript.note}</p>}
          <div className="transcript">
            {run.transcript.segments.map((s, i) => (
              <div key={i}><span className="muted small">{fmtTime(s.start)}</span> {s.text}</div>
            ))}
          </div>
        </section>
      )}

      {scores.length > 0 && (
        <section>
          <h4>Persona match <span className="muted small">(cosine similarity of keywords and persona, {run.embedding_engine})</span></h4>
          <div className="scores">
            {scores.map((s) => (
              <div key={s.personaId} className={`score-row ${selected.has(s.personaId) ? 'selected' : ''}`} title={personas.get(s.personaId)?.description}>
                <span className="score-name">{personas.get(s.personaId)?.name ?? s.personaId}</span>
                <span className="bar"><span style={{ width: `${Math.max(0, s.score / max) * 100}%` }} /></span>
                <span className="score-val">{s.score.toFixed(2)}</span>
              </div>
            ))}
          </div>
          <p className="muted small">Highlighted rows were picked to comment.</p>
        </section>
      )}

      {run.thread_personas && (
        <section>
          <h4>Threads</h4>
          <ul className="small">
            {Object.entries(run.thread_personas).map(([cid, pids]) => {
              const c = run.primary_comments?.find((x) => x.id === cid);
              return (
                <li key={cid}>
                  Replies to <strong>@{c?.author}</strong> from {pids.map((p) => `@${personas.get(p)?.name}`).join(', ')}
                </li>
              );
            })}
          </ul>
        </section>
      )}
    </details>
  );
}
