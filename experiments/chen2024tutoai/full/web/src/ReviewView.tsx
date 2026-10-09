// Process 4: guided interface where the creator inspects, corrects and completes the components.
import { useEffect, useRef } from 'react';
import { setState, useAppState, getState } from './store';
import { registerPlayer, seek } from './player';
import { formatTime } from './lib/transcript';
import { TASKS, defaultThumbnails, defaultObjectImages, recropObjectImages } from './review';
import { StepsTask } from './tasks/StepsTask';
import { ThumbnailsTask } from './tasks/ThumbnailsTask';
import { ObjectsTask } from './tasks/ObjectsTask';
import { ObjectImagesTask } from './tasks/ObjectImagesTask';
import { CropTask } from './tasks/CropTask';
import { DependenciesTask } from './tasks/DependenciesTask';
import { TutorialTask } from './tasks/TutorialTask';

/** "Skip" retains the AI defaults for the task. */
async function resetTask(i: number) {
  const s = getState();
  switch (i) {
    case 0: setState({ steps_2: structuredClone(s.steps_1) }); break;
    case 1: setState({ thumbnails_1: defaultThumbnails() }); break;
    case 2: {
      const ids = new Set((s.steps_2 ?? []).map((x) => x.id));
      setState({
        objects_2: structuredClone(s.objects_1),
        step_objects_2: (s.steps_2 ?? []).map((st) => ({ stepId: st.id, objectIds: [...(s.step_objects_1?.find((so) => so.stepId === st.id)?.objectIds ?? [])] })).filter((so) => ids.has(so.stepId)),
      });
      break;
    }
    case 3: setState({ object_images_1: await defaultObjectImages() }); break;
    case 4: setState({ object_regions_2: structuredClone(s.object_regions_1) }); await recropObjectImages(); break;
    case 5: setState({ dependencies_3: structuredClone(s.dependencies_2) }); break;
  }
}

export function ReviewView() {
  const s = useAppState();
  const videoRef = useRef<HTMLVideoElement>(null);
  useEffect(() => { registerPlayer(videoRef.current); return () => registerPlayer(null); }, []);

  const go = (i: number) => setState({ task: i });
  const finish = (how: 'done' | 'skipped') => setState((st) => ({ tasksDone: { ...st.tasksDone, [st.task]: how }, task: Math.min(st.task + 1, TASKS.length - 1) }));

  const Task = [StepsTask, ThumbnailsTask, ObjectsTask, ObjectImagesTask, CropTask, DependenciesTask, TutorialTask][s.task];
  const isLast = s.task === TASKS.length - 1;

  return (
    <main className="review">
      <aside className="tasks">
        <h3>Editing tasks</h3>
        <ol>
          {TASKS.map((t, i) => (
            <li key={t.id} className={(i === s.task ? 'active ' : '') + (s.tasksDone[i] ?? '')} onClick={() => go(i)}>
              <span className="tick">{s.tasksDone[i] === 'done' ? '✓' : s.tasksDone[i] === 'skipped' ? '↷' : i + 1}</span>
              <div>
                {t.title}
                <div className="small muted">{t.hint}</div>
              </div>
            </li>
          ))}
        </ol>
        <button className="link small" onClick={() => setState({ phase: 'extract' })}>← back to AI extraction</button>
      </aside>
      <section className="work">
        <div className="task-head">
          <h2>{s.task + 1}. {TASKS[s.task].title}</h2>
          {!isLast && (
            <div className="row">
              <button title="Discard edits for this task and keep the AI-generated defaults" onClick={async () => { await resetTask(s.task); finish('skipped'); }}>Skip — keep AI defaults</button>
              <button className="primary" onClick={() => finish('done')}>Done, next →</button>
            </div>
          )}
        </div>
        <Task />
      </section>
      <aside className="player">
        <video ref={videoRef} src={s.video_1?.url} controls />
        <h4>Transcript</h4>
        <div className="transcript">
          {s.transcript_1.map((seg, i) => (
            <div key={i} onClick={() => seek(seg.start)}><span className="ts">{formatTime(seg.start)}</span> {seg.text}</div>
          ))}
        </div>
      </aside>
    </main>
  );
}
