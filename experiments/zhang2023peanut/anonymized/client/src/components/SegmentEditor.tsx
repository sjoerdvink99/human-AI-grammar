// processes 5 & 6: [human modify] r24 + r20* -> r20_2 / r20_3
import { useEffect, useState } from 'react';
import type { Segment } from '../../../shared/types';
import { splitSegment } from '../../../shared/tools';
import { colorFor, fmtTime } from '../colors';

interface Props {
  segments: Segment[];
  selectedId: string | null;
  time: number; // r24
  labels: string[];
  duration: number;
  onSelect: (id: string | null) => void;
  onCommit: (next: Segment[]) => Promise<void>;
}

export function SegmentEditor({ segments, selectedId, time, labels, duration, onSelect, onCommit }: Props) {
  const seg = segments.find((s) => s.id === selectedId) ?? null;
  const [draft, setDraft] = useState<Segment | null>(seg);
  const [err, setErr] = useState('');
  useEffect(() => { setDraft(seg); setErr(''); }, [selectedId, seg?.start, seg?.end, seg?.label]);

  const commit = async (next: Segment[]) => {
    setErr('');
    try { await onCommit(next); } catch (e: any) { setErr(e.message); }
  };
  const replace = (s: Segment) => commit(segments.map((x) => (x.id === s.id ? { ...s, source: 'edited' } : x)));

  return (
    <div className="segment-editor">
      <div className="row">
        <strong>Segments</strong>
        <span className="muted">selected time <span className="mono">{fmtTime(time)}</span></span>
      </div>
      {draft ? (
        <div className="editor-form">
          <label>Label
            <select value={draft.label} onChange={(e) => setDraft({ ...draft, label: e.target.value })}>
              {labels.map((l) => <option key={l}>{l}</option>)}
            </select>
          </label>
          <label>Start <input type="number" step={0.1} min={0} max={duration} value={Number(draft.start.toFixed(2))} onChange={(e) => setDraft({ ...draft, start: Number(e.target.value) })} /></label>
          <label>End <input type="number" step={0.1} min={0} max={duration} value={Number(draft.end.toFixed(2))} onChange={(e) => setDraft({ ...draft, end: Number(e.target.value) })} /></label>
          <div className="row wrap">
            <button className="primary" onClick={() => replace(draft)}>Save</button>
            <button onClick={() => replace({ ...draft, start: time })} disabled={time >= draft.end}>Start ← time</button>
            <button onClick={() => replace({ ...draft, end: time })} disabled={time <= draft.start}>End ← time</button>
            <button onClick={() => { const parts = splitSegment(draft, time); if (parts) commit(segments.flatMap((x) => (x.id === draft.id ? parts : [x]))); }} disabled={time <= draft.start || time >= draft.end}>Split at time</button>
            <button className="danger" onClick={() => { commit(segments.filter((x) => x.id !== draft.id)); onSelect(null); }}>Delete</button>
          </div>
          <div className="muted small">source: {draft.source} · {draft.keyframes.length} keyframe box(es)</div>
        </div>
      ) : <p className="muted small">Select a bar on the timeline to edit it.</p>}
      {err && <div className="error">{err}</div>}
      <ul className="seg-list">
        {[...segments].sort((a, b) => a.start - b.start).map((s) => (
          <li key={s.id} className={s.id === selectedId ? 'selected' : ''} onClick={() => onSelect(s.id)}>
            <span className="dot" style={{ background: colorFor(s.label) }} />{s.label}
            <span className="mono muted">{fmtTime(s.start)}–{fmtTime(s.end)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
