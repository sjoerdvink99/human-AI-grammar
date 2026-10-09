// Process 1 (reconstruct the scene graph) and Process 2 (localize the user).
import { useEffect, useState } from 'react';
import { api, type FullState } from '../api';
import { captureDemoQueryPhoto, captureDemoScan } from '../demoRoom';
import type { Job } from '../../../server/types';

export function ScanPanel({ st, refresh }: { st: FullState; refresh: () => void }) {
  const [frames, setFrames] = useState<{ images: Blob[]; scan: unknown } | null>(null);
  const [previews, setPreviews] = useState<string[]>([]);
  const [job, setJob] = useState<Job | null>(null);
  const [err, setErr] = useState('');
  const [query, setQuery] = useState<{ blob: Blob; url: string; truePose?: { x: number; z: number; yawDeg: number } } | null>(null);
  const [localizing, setLocalizing] = useState(false);

  useEffect(() => {
    if (!job || job.status !== 'running') return;
    const t = setInterval(async () => {
      const j = await api.job(job.id);
      setJob(j);
      refresh();
    }, 1500);
    return () => clearInterval(t);
  }, [job?.id, job?.status]);

  const demo = async () => {
    setErr('');
    const f = await captureDemoScan();
    setFrames(f);
    setPreviews(f.images.map((b) => URL.createObjectURL(b)));
  };
  const upload = async (files: FileList | null) => {
    if (!files) return;
    const list = [...files];
    const scanFile = list.find((f) => f.name.endsWith('.json'));
    const imgs = list.filter((f) => f.type.startsWith('image/')).sort((a, b) => a.name.localeCompare(b.name));
    if (!scanFile) return setErr('Include scan.json with the photos.');
    setFrames({ images: imgs, scan: JSON.parse(await scanFile.text()) });
    setPreviews(imgs.map((b) => URL.createObjectURL(b)));
  };
  const reconstruct = async () => {
    if (!frames) return;
    setErr('');
    try {
      const { jobId } = await api.scan(frames.images, frames.scan);
      setJob(await api.job(jobId));
    } catch (e) {
      setErr(String((e as Error).message));
    }
  };
  const takePhoto = async () => {
    const q = await captureDemoQueryPhoto();
    setQuery({ blob: q.blob, url: URL.createObjectURL(q.blob), truePose: q.truePose });
  };
  const localize = async () => {
    if (!query) return;
    setLocalizing(true);
    setErr('');
    try {
      await api.localize([query.blob]);
      refresh();
    } catch (e) {
      setErr(String((e as Error).message));
    } finally {
      setLocalizing(false);
    }
  };

  const scan = st.scan;
  return (
    <div className="panel">
      <h3>P1 · Reconstruct the room</h3>
      <p className="muted">Photos (r1) + camera poses (r2) + sparse depth (r3) → scene graph (r10).</p>
      <div className="row">
        <button onClick={demo}>Capture demo scan</button>
        <label className="button secondary">
          Upload photos + scan.json
          <input type="file" multiple accept="image/*,.json" hidden onChange={(e) => upload(e.target.files)} />
        </label>
      </div>
      {previews.length > 0 && (
        <>
          <div className="thumbs">{previews.map((u) => <img key={u} src={u} />)}</div>
          <button className="primary" onClick={reconstruct} disabled={job?.status === 'running'}>
            Reconstruct scene graph
          </button>
        </>
      )}
      {job && (
        <ol className="steps">
          {job.steps.map((s, i) => (
            <li key={i} className={s.status}>
              <b>{s.id}</b> {s.detail}
            </li>
          ))}
          {job.status === 'error' && <li className="error">{job.error}</li>}
        </ol>
      )}
      {scan?.r1?.[0]?.version === 2 && (
        <details>
          <summary>Enhanced photos (r1_2) and object masks (r6_2)</summary>
          <div className="thumbs">
            {scan.r1.map((im) => (
              <div key={im.id} className="maskthumb" title={im.enhancement?.rationale}>
                <img src={im.url} />
                {scan.r6?.filter((m) => m.imageId === im.id).map((m) => (
                  <div key={m.maskId} className="maskbox" style={{ left: `${m.bbox[0] * 100}%`, top: `${m.bbox[1] * 100}%`, width: `${(m.bbox[2] - m.bbox[0]) * 100}%`, height: `${(m.bbox[3] - m.bbox[1]) * 100}%` }} />
                ))}
              </div>
            ))}
          </div>
        </details>
      )}
      {scan?.r9 && (
        <details>
          <summary>Object crops (r7) and labels (r9)</summary>
          <div className="crops">
            {scan.r7?.map((c) => {
              const l = scan.r9!.find((x) => x.maskId === c.maskId);
              return (
                <figure key={c.maskId}>
                  <img src={c.url} />
                  <figcaption>
                    <b>{l?.label ?? '—'}</b>
                    <br />
                    <span className="muted">{l?.description}</span>
                  </figcaption>
                </figure>
              );
            })}
          </div>
        </details>
      )}

      <h3>P2 · Localize me</h3>
      <p className="muted">A photo from where you stand (r11) is matched against the graph → your pose (r12).</p>
      <div className="row">
        <button onClick={takePhoto} disabled={!st.graph}>Take photo in demo room</button>
        <label className={`button secondary ${!st.graph ? 'disabled' : ''}`}>
          Upload photo
          <input type="file" accept="image/*" hidden disabled={!st.graph} onChange={(e) => e.target.files?.[0] && setQuery({ blob: e.target.files[0], url: URL.createObjectURL(e.target.files[0]) })} />
        </label>
      </div>
      {query && (
        <>
          <img className="query" src={query.url} />
          <button className="primary" onClick={localize} disabled={localizing}>{localizing ? 'Matching…' : 'Localize'}</button>
        </>
      )}
      {st.userPose && (
        <div className="kv">
          <div>estimated</div>
          <div>x {st.userPose.position[0].toFixed(2)}, z {st.userPose.position[2].toFixed(2)}, yaw {st.userPose.yawDeg.toFixed(0)}° (match {st.userPose.matchScore.toFixed(2)})</div>
          {query?.truePose && (
            <>
              <div>true (demo)</div>
              <div>x {query.truePose.x.toFixed(2)}, z {query.truePose.z.toFixed(2)}, yaw {query.truePose.yawDeg.toFixed(0)}°</div>
            </>
          )}
        </div>
      )}
      {err && <div className="error">{err}</div>}
    </div>
  );
}
