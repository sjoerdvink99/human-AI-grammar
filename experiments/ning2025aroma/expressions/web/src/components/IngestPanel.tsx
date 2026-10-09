// Process 1 UI: upload video_recipe, run tool_1/tool_2 in the browser, watch model_1/model_2/compose on the server.
import { useEffect, useState } from 'react';
import type { IngestStatus } from '../../../shared/types';
import { api } from '../api';
import { decodeTo16kMono } from '../media/audio';
import { extractKeyframes } from '../media/keyframes';
import { fmt } from '../format';

const STAGES: { key: string; label: string }[] = [
  { key: 'browser', label: 'tool_1 / tool_2 extract — audio & keyframes' },
  { key: 'transcribing', label: 'tool_1 extract — transcript' },
  { key: 'describing_visuals', label: 'model_1 extract — visual descriptions' },
  { key: 'describing_sounds', label: 'model_2 extract — sound descriptions' },
  { key: 'composing', label: 'tool_1 compose — recipe knowledge' },
];

export function IngestPanel({ recipeId, onCreated, onReady }: {
  recipeId: string | null;
  onCreated: (id: string) => void;
  onReady: (s: IngestStatus) => void;
}) {
  const [file, setFile] = useState<File | null>(null);
  const [title, setTitle] = useState('');
  const [status, setStatus] = useState<IngestStatus | null>(null);
  const [browserStep, setBrowserStep] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // poll server status
  useEffect(() => {
    if (!recipeId) { setStatus(null); return; }
    let stop = false;
    const tick = async () => {
      try {
        const s = await api.recipeStatus(recipeId);
        if (stop) return;
        setStatus(s);
        if (s.stage === 'ready') return onReady(s);
        if (s.stage === 'error') return;
      } catch (e) { setError((e as Error).message); }
      if (!stop) setTimeout(tick, 1200);
    };
    tick();
    return () => { stop = true; };
  }, [recipeId, onReady]);

  async function start() {
    if (!file) return;
    setError(null);
    try {
      setBrowserStep('Uploading video…');
      const s = await api.uploadRecipe(file, title);
      onCreated(s.recipeId);
      setBrowserStep('Decoding audio track…');
      const pcm = await decodeTo16kMono(file);
      setBrowserStep('Uploading audio…');
      await api.uploadRecipeAudio(s.recipeId, pcm);
      const kf = await extractKeyframes(file, (d, t, phase) => setBrowserStep(`${phase}… ${d}/${t}`));
      setBrowserStep(`Uploading ${kf.frames.length} keyframes…`);
      await api.uploadKeyframes(s.recipeId, kf.frames, kf.times);
      setBrowserStep(null);
    } catch (e) {
      setError((e as Error).message);
      setBrowserStep(null);
    }
  }

  const stage = browserStep ? 'browser' : status?.stage;
  const stageIdx = STAGES.findIndex((s) => s.key === stage);

  return (
    <div className="ingest">
      {!recipeId && (
        <section className="card upload">
          <h2>Prepare a recipe video</h2>
          <p className="muted">The video is analysed once: speech is transcribed, keyframes are described, and kitchen sounds are characterised. The result is the recipe knowledge the assistant uses while you cook.</p>
          <label className="field">
            <span>Recipe video</span>
            <input type="file" accept="video/*" onChange={(e) => { const f = e.target.files?.[0] ?? null; setFile(f); if (f && !title) setTitle(f.name.replace(/\.[^.]+$/, '')); }} />
          </label>
          <label className="field">
            <span>Title</span>
            <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Shakshuka" />
          </label>
          <button className="primary" disabled={!file} onClick={start}>Analyse video</button>
        </section>
      )}

      {(recipeId || browserStep) && (
        <section className="card">
          <h2>{status?.title ?? title} <span className="muted small">— analysing</span></h2>
          <ol className="stages">
            {STAGES.map((s, i) => (
              <li key={s.key} className={stage === 'ready' || (stageIdx >= 0 && i < stageIdx) ? 'done' : i === stageIdx ? 'active' : ''}>
                {s.label}
                {i === stageIdx && (
                  <span className="muted small"> {browserStep ?? status?.message}{status?.progress && stage !== 'browser' ? ` (${status.progress.done}/${status.progress.total})` : ''}</span>
                )}
              </li>
            ))}
          </ol>
          {(error || status?.error) && <p className="error">{error ?? status?.error}</p>}
        </section>
      )}

      {status && (
        <div className="ingest-grid">
          <section className="card">
            <h3>Transcript <span className="tag">transcript_1</span></h3>
            {status.transcript ? (
              <ul className="transcript">
                {status.transcript.map((c, i) => <li key={i}><span className="ts">{fmt(c.start)}</span> {c.text}</li>)}
                {status.transcript.length === 0 && <li className="muted">(no speech found)</li>}
              </ul>
            ) : <p className="muted">pending…</p>}
          </section>
          <section className="card">
            <h3>Keyframes <span className="tag">keyframes_1* → visual_descriptions_1*</span></h3>
            <div className="gallery">
              {(status.keyframes ?? []).map((k) => {
                const d = status.visualDescriptions?.find((v) => v.keyframe === k.index);
                return (
                  <figure key={k.index}>
                    <img src={k.url} alt={`keyframe at ${fmt(k.time)}`} />
                    <figcaption><span className="ts">{fmt(k.time)}</span> {d ? d.description : <span className="muted">describing…</span>}</figcaption>
                  </figure>
                );
              })}
            </div>
          </section>
          <section className="card">
            <h3>Sounds <span className="tag">sound_descriptions_1*</span></h3>
            {status.soundDescriptions ? (
              <ul className="transcript">
                {status.soundDescriptions.map((s) => <li key={s.window}><span className="ts">{fmt(s.start)}</span> {s.description}</li>)}
              </ul>
            ) : status.audioFeatures ? (
              <SoundMeter features={status.audioFeatures} />
            ) : <p className="muted">pending…</p>}
          </section>
        </div>
      )}
    </div>
  );
}

function SoundMeter({ features }: { features: NonNullable<IngestStatus['audioFeatures']> }) {
  return (
    <div>
      <p className="muted small">Loudness per 10 s window (described next by model_2):</p>
      <div className="meter">
        {features.map((f) => (
          <div key={f.window} title={`${fmt(f.start)} ${f.rmsDb} dBFS`} style={{ height: `${Math.max(2, Math.min(100, (f.rmsDb + 70) * 1.6))}%` }} />
        ))}
      </div>
    </div>
  );
}
