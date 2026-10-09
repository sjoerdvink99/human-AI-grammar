import { useState } from 'react';
import type { Step } from '../../../server/types.ts';
import type { Current } from '../../../server/current.ts';
import { api, fmt, newId, type ProjectView } from '../api';
import type { Edit } from './Editor';

interface Props {
  project: ProjectView;
  cur: Current;
  edit: Edit;
  ready: boolean;
  seek: (t: number) => void;
  videoTime: number;
}

/** Process 4: [human modify] steps_1 -> steps_2 and [human select] thumbnail_candidates_1 -> thumbnails_1. */
export default function StepsPanel({ project, cur, edit, ready, seek, videoTime }: Props) {
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const steps = cur.steps;
  const objName = new Map(cur.objects.map((o) => [o.id, o.name]));

  const setSteps = (next: Step[]) => edit({ steps_2: [...next].sort((a, b) => a.start - b.start) });
  const update = (id: string, patch: Partial<Step>) => setSteps(steps.map((s) => (s.id === id ? { ...s, ...patch } : s)));
  const remove = (id: string) => {
    if (!confirm('Delete this step?')) return;
    const thumbnails = { ...project.thumbnails_1 };
    delete thumbnails[id];
    edit({ steps_2: steps.filter((s) => s.id !== id), thumbnails_1: thumbnails });
  };
  const add = () => {
    const t = Math.round(videoTime * 10) / 10;
    const end = Math.min(project.video_1?.duration ?? t + 10, t + 10);
    const id = newId('s', [...steps.map((s) => s.id), ...(project.steps_1 ?? []).map((s) => s.id)]);
    setSteps([...steps, { id, title: 'New step', description: '', start: t, end: Math.max(end, t + 1) }]);
  };

  if (!project.steps_1) {
    return (
      <>
        <h2>Steps</h2>
        <p className="muted placeholder">{project.processes.p1.status === 'error' ? 'Step extraction failed.' : 'Extracting steps…'}</p>
      </>
    );
  }

  return (
    <>
      <div className="panel-head">
        <h2>Steps</h2>
        <span className="muted">{project.steps_2 ? 'edited' : 'model draft'}</span>
        {project.steps_2 && ready && (
          <button className="small ghost" onClick={() => confirm('Discard your step edits?') && edit({ steps_2: null })}>
            Reset
          </button>
        )}
        <button className="small" disabled={!ready} onClick={add} title="Adds a step at the current video time">
          + Step at {fmt(videoTime)}
        </button>
      </div>
      <fieldset disabled={!ready} className="list">
        {steps.map((s, i) => {
          const cand = project.thumbnail_candidates_1?.find((c) => c.stepId === s.id);
          const chosen = project.thumbnails_1[s.id] ?? cand?.frameIds[0];
          const inRange = project.frames.filter((f) => f.t >= s.start && f.t <= s.end);
          const strip = expanded[s.id] ? inRange.map((f) => f.id) : cand?.frameIds ?? [];
          const uses = cur.stepObjects.find((so) => so.stepId === s.id)?.objectIds ?? [];
          return (
            <article key={s.id} className="step-card">
              <div className="step-row">
                <span className="num">{i + 1}</span>
                <input className="step-title" value={s.title} onChange={(e) => update(s.id, { title: e.target.value })} />
                <button className="icon" type="button" title="Delete step" onClick={() => remove(s.id)}>
                  ✕
                </button>
              </div>
              <div className="thumb-row">
                {chosen ? (
                  <img className="thumb-main" src={api.frameUrl(project.id, chosen)} alt="" onClick={() => seek(s.start)} />
                ) : (
                  <div className="thumb-main empty">{project.thumbnail_candidates_1 ? 'no frame' : 'choosing…'}</div>
                )}
                <textarea rows={4} value={s.description} placeholder="Describe how to do this step" onChange={(e) => update(s.id, { description: e.target.value })} />
              </div>
              <div className="time-row">
                <button type="button" className="small ghost" onClick={() => seek(s.start)}>
                  ▶ {fmt(s.start)}–{fmt(s.end)}
                </button>
                <label>
                  start
                  <input type="number" step="0.1" value={s.start} onChange={(e) => update(s.id, { start: Number(e.target.value) })} />
                </label>
                <button type="button" className="small ghost" title="Set start to the current video time" onClick={() => update(s.id, { start: Math.round(videoTime * 10) / 10 })}>
                  ⇤ now
                </button>
                <label>
                  end
                  <input type="number" step="0.1" value={s.end} onChange={(e) => update(s.id, { end: Number(e.target.value) })} />
                </label>
                <button type="button" className="small ghost" title="Set end to the current video time" onClick={() => update(s.id, { end: Math.round(videoTime * 10) / 10 })}>
                  now ⇥
                </button>
              </div>
              <div className="cand">
                <span className="muted small-label">
                  Thumbnail {expanded[s.id] ? '(all frames in step)' : '(model suggestions)'}
                </span>
                <div className="strip">
                  {strip.map((fid, rank) => (
                    <img
                      key={fid}
                      src={api.frameUrl(project.id, fid)}
                      className={fid === chosen ? 'chosen' : ''}
                      title={!expanded[s.id] && rank === 0 && cand?.reason ? `Model's pick: ${cand.reason}` : `Frame ${fid}`}
                      onClick={() => ready && edit({ thumbnails_1: { ...project.thumbnails_1, [s.id]: fid } })}
                      alt=""
                    />
                  ))}
                  <button type="button" className="small ghost" onClick={() => setExpanded({ ...expanded, [s.id]: !expanded[s.id] })}>
                    {expanded[s.id] ? 'Suggestions' : `All (${inRange.length})`}
                  </button>
                </div>
              </div>
              {uses.length > 0 && (
                <div className="chips">
                  {uses.map((o) => (
                    <span className="chip" key={o}>
                      {objName.get(o)}
                    </span>
                  ))}
                </div>
              )}
            </article>
          );
        })}
      </fieldset>
    </>
  );
}
