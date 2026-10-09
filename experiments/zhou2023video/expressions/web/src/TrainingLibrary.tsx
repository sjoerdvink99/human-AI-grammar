// Process 1: (training_videos)* → [human_1 select] → (exemplar_videos)*
import { useEffect, useMemo, useState } from 'react';
import type { TrainingVideo } from '../../shared/types';
import { api, frameUrl, videoUrl, type Meta } from './api';
import { extractKeyframes } from './frames';

export function TrainingLibrary({ meta }: { meta: Meta }) {
  const [videos, setVideos] = useState<TrainingVideo[]>([]);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [filter, setFilter] = useState<string>('all');
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // upload form
  const [file, setFile] = useState<File | null>(null);
  const [actionId, setActionId] = useState(meta.actions[0].id);
  const [grade, setGrade] = useState(0);
  const action = meta.actions.find((a) => a.id === actionId)!;

  const load = () => api.trainingVideos().then((v) => { setVideos(v); setSelected(new Set(v.filter((x) => x.exemplar).map((x) => x.id))); });
  useEffect(() => { load().catch((e) => setError(e.message)); }, []);

  const saved = useMemo(() => new Set(videos.filter((v) => v.exemplar).map((v) => v.id)), [videos]);
  const dirty = saved.size !== selected.size || [...selected].some((id) => !saved.has(id));
  const shown = videos.filter((v) => filter === 'all' || v.actionId === filter);

  async function upload() {
    if (!file) return;
    setError(null);
    try {
      setBusy('Extracting keyframes…');
      const extracted = await extractKeyframes(file);
      setBusy('Uploading…');
      await api.upload('training-videos', file, extracted, { actionId, knownGrade: grade });
      setFile(null);
      (document.getElementById('train-file') as HTMLInputElement).value = '';
      await load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  function toggle(id: string) {
    const next = new Set(selected);
    if (next.has(id)) next.delete(id); else next.add(id);
    setSelected(next);
  }

  async function saveSelection() {
    setError(null);
    try { setVideos(await api.setExemplars([...selected])); } catch (e) { setError((e as Error).message); }
  }

  async function remove(id: string) {
    if (!confirm('Delete this training video?')) return;
    await api.deleteTrainingVideo(id);
    await load();
  }

  return (
    <section>
      <div className="section-head">
        <h2>Exemplar library</h2>
        <p className="muted">Upload graded training videos, then select the ones the grading model should compare patients against.</p>
      </div>

      <div className="panel upload-panel">
        <h3>Add training video</h3>
        <div className="row">
          <label className="field">Video file
            <input id="train-file" type="file" accept="video/*" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
          </label>
          <label className="field">CMAS item
            <select value={actionId} onChange={(e) => { setActionId(e.target.value); setGrade(0); }}>
              {meta.actions.map((a) => <option key={a.id} value={a.id}>{a.number}. {a.name}</option>)}
            </select>
          </label>
          <label className="field">Known grade
            <select value={grade} onChange={(e) => setGrade(Number(e.target.value))}>
              {action.gradeDescriptions.map((d, i) => <option key={i} value={i}>{i} — {d}</option>)}
            </select>
          </label>
          <button className="primary" disabled={!file || !!busy} onClick={upload}>{busy ?? 'Add'}</button>
        </div>
      </div>

      {error && <div className="error">{error}</div>}

      <div className="toolbar">
        <label className="field inline">Show
          <select value={filter} onChange={(e) => setFilter(e.target.value)}>
            <option value="all">All items</option>
            {meta.actions.map((a) => <option key={a.id} value={a.id}>{a.number}. {a.name}</option>)}
          </select>
        </label>
        <span className="muted">{selected.size} of {videos.length} selected as exemplars</span>
        <button className="primary" disabled={!dirty} onClick={saveSelection}>Save exemplar selection</button>
        {dirty && <button onClick={() => setSelected(new Set(saved))}>Discard changes</button>}
      </div>

      {shown.length === 0 && <p className="muted empty">No training videos yet.</p>}
      <div className="grid">
        {shown.map((v) => {
          const a = meta.actions.find((x) => x.id === v.actionId)!;
          const isSel = selected.has(v.id);
          return (
            <div key={v.id} className={`card selectable ${isSel ? 'selected' : ''}`} onClick={() => toggle(v.id)}>
              <video
                src={videoUrl(v)} poster={frameUrl(v, 0)} muted loop playsInline preload="none"
                onMouseEnter={(e) => void e.currentTarget.play().catch(() => {})}
                onMouseLeave={(e) => e.currentTarget.pause()}
              />
              <div className="card-body">
                <label className="check" onClick={(e) => e.stopPropagation()}>
                  <input type="checkbox" checked={isSel} onChange={() => toggle(v.id)} /> Exemplar
                </label>
                <div><strong>{a.number}. {a.name}</strong></div>
                <div className="small">Grade {v.knownGrade} / {a.maxGrade} — {a.gradeDescriptions[v.knownGrade]}</div>
                <div className="muted small">{v.originalName} · {v.duration.toFixed(1)} s{v.features ? ' · features cached' : ''}</div>
                <button className="link danger" onClick={(e) => { e.stopPropagation(); void remove(v.id); }}>Delete</button>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
