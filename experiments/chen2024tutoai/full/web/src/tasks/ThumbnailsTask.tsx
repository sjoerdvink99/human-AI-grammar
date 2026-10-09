// P4.2 [human select]: thumbnail_candidates_1 -> thumbnails_1
import { setState, useAppState } from '../store';
import { candidatesForStep, captureCurrentFrame } from '../review';
import { formatTime } from '../lib/transcript';
import { seek } from '../player';

export function ThumbnailsTask() {
  const s = useAppState();
  const steps = [...(s.steps_2 ?? [])].sort((a, b) => a.start - b.start);
  const choose = (stepId: string, key: string) => setState((st) => ({ thumbnails_1: { ...st.thumbnails_1, [stepId]: key } }));
  return (
    <div>
      <p className="muted">Click the frame that best illustrates each step. The candidates come from the shot-boundary detector.</p>
      {steps.map((st, i) => {
        const cands = candidatesForStep(st.id);
        return (
          <div key={st.id} className="thumb-row">
            <div className="thumb-label"><span className="n">{i + 1}</span> {st.description}</div>
            <div className="gallery">
              {cands.map((k) => s.frames[k] && (
                <figure key={k} className={'frame' + (s.thumbnails_1[st.id] === k ? ' selected' : '')} onClick={() => choose(st.id, k)}>
                  <img src={s.frames[k].dataUrl} alt="" />
                  <figcaption onClick={(e) => { e.stopPropagation(); seek(s.frames[k].time); }}>{formatTime(s.frames[k].time)}</figcaption>
                </figure>
              ))}
              {!cands.length && <span className="muted small">No candidates for this step.</span>}
              <button className="capture" onClick={async () => { const k = await captureCurrentFrame(st.id); if (k) choose(st.id, k); }}>+ use current<br />player frame</button>
            </div>
          </div>
        );
      })}
    </div>
  );
}
