import { useState } from 'react';
import type { SessionState } from '../../shared/types.ts';
import { api, toWav } from '../api.ts';

interface Props {
  s: SessionState;
  busy: string | null;
  run: (label: string, fn: () => Promise<SessionState>) => void;
}

export function DataPanel({ s, busy, run }: Props) {
  const [w, setW] = useState(String(s.floorPlan?.widthM ?? 12));
  const [h, setH] = useState(String(s.floorPlan?.heightM ?? 8));
  const fallbacks = s.utteranceLabels.filter((l) => l.fallback).length;

  return (
    <div className="panel">
      <h3>Session data</h3>

      <label className="file">
        <span>Audio (r4) — one file per participant, plus optional transcripts</span>
        <input
          type="file"
          multiple
          accept="audio/*,.wav,.json,.srt,.vtt"
          disabled={!!busy}
          onChange={async (e) => {
            const files = await Promise.all([...(e.target.files ?? [])].map(toWav));
            if (files.length) run('Extracting audio features (tool_1)…', () => api.upload('/api/audio', files));
          }}
        />
      </label>
      <div className="meta">
        {s.audio.length ? s.audio.map((a) => `${a.participant} (${a.duration.toFixed(0)} s${a.transcriptFile ? ', transcript' : ''})`).join(', ') : 'none'}
      </div>

      <label className="file">
        <span>Positions (r6) — CSV: time, participant, x, y (metres)</span>
        <input type="file" accept=".csv,text/csv" disabled={!!busy} onChange={(e) => e.target.files?.[0] && run('Loading positions…', () => api.upload('/api/positions', e.target.files![0]))} />
      </label>
      <div className="meta">{s.positions.length ? `${s.positions.length} rows` : 'none'}</div>

      <label className="file">
        <span>Floor plan (r9) — image covering the room</span>
        <input
          type="file"
          accept="image/*"
          disabled={!!busy}
          onChange={(e) => e.target.files?.[0] && run('Uploading floor plan…', () => api.upload('/api/floorplan', e.target.files![0], { widthM: w, heightM: h }))}
        />
      </label>
      <div className="row">
        <span>Room</span>
        <input className="num" value={w} onChange={(e) => setW(e.target.value)} /> ×
        <input className="num" value={h} onChange={(e) => setH(e.target.value)} /> m
        <button disabled={!!busy || !s.floorPlan} onClick={() => run('Saving room size…', () => api.post('/api/floorplan', { widthM: w, heightM: h }))}>
          Set
        </button>
      </div>

      <label className="file">
        <span>Session video (r17) — optional</span>
        <input type="file" accept="video/*" disabled={!!busy} onChange={(e) => e.target.files?.[0] && run('Uploading video…', () => api.upload('/api/video', e.target.files![0]))} />
      </label>

      <div className="speech">
        <button className="primary" disabled={!!busy || !s.audio.length} onClick={() => run('Transcribing (model_1) and classifying dialogue acts (model_2)…', api.speech)}>
          {s.utterances.length ? 'Re-run transcription & dialogue acts' : 'Transcribe & classify speech'}
        </button>
        <div className="meta">
          {s.utterances.length
            ? `${s.utterances.length} utterances via ${s.transcriptionProvider}; ${s.utteranceLabels.length} labelled${fallbacks ? `, ${fallbacks} defaulted to "other"` : ''}`
            : 'Not run yet (P7)'}
        </div>
      </div>

      <div className="row">
        <button disabled={!!busy} onClick={() => run('Loading sample…', api.sample)}>
          Load sample
        </button>
        <button disabled={!!busy} onClick={() => confirm('Delete all session data?') && run('Resetting…', api.reset)}>
          Reset
        </button>
      </div>
    </div>
  );
}
