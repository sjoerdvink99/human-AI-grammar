import { useEffect, useState } from 'react';
import type { GroundingParams } from '../../../shared/types';
import { api } from '../api';

/** Process 7 status: model_3 train runs on the server whenever confirmed keyframe labels change. */
export function GroundingStatus({ projectId, keyframeCount }: { projectId: string; keyframeCount: number }) {
  const [g, setG] = useState<GroundingParams | null>(null);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    let stop = false;
    let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      try {
        const r = await api.training(projectId);
        if (stop) return;
        setG(r.grounding);
        setRunning(r.running);
        setError(r.error);
        if (r.running) timer = setTimeout(poll, 2500);
      } catch { /* ignore */ }
    };
    // Training is scheduled ~1.5 s after a keyframe save; poll shortly after each change.
    timer = setTimeout(poll, 300);
    const t2 = setTimeout(poll, 2200);
    return () => { stop = true; clearTimeout(timer); clearTimeout(t2); };
  }, [projectId, keyframeCount]);

  return (
    <div className="grounding" data-testid="grounding">
      <button className="pill" onClick={() => setOpen((o) => !o)}>
        {running ? <span className="spinner" /> : '◆'} Grounding model {g ? `v${g.version} · ${g.trainedOn} keyframes` : '· not adapted yet'}
        {running && ' · adapting…'}
      </button>
      {error && <span className="error small">training failed: {error}</span>}
      {open && g && (
        <div className="popover">
          <div className="muted">{g.notes}</div>
          <table>
            <tbody>
              {Object.entries(g.pairWeights).flatMap(([obj, sounds]) =>
                Object.entries(sounds).map(([snd, w]) => (
                  <tr key={obj + snd}>
                    <td>{obj}</td><td>→ {snd}</td>
                    <td><span className="bar"><span style={{ width: `${w * 100}%` }} /></span></td>
                    <td>{w.toFixed(2)}</td>
                  </tr>
                )),
              )}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
