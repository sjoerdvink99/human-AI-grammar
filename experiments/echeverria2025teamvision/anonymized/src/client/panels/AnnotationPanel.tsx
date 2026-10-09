import { useState } from 'react';
import type { EpisodeRecord, LabelRecord, SessionState } from '../../shared/types.ts';
import { fmtTime, uid } from '../util.ts';

interface Props {
  s: SessionState;
  color: (p: string) => string;
  armed: string | null;
  setArmed: (c: string | null) => void;
  playhead: number;
  save: (patch: Partial<Pick<SessionState, 'categories' | 'labels' | 'episodes'>>) => void;
  onSelectLabel: (l: LabelRecord) => void;
  onSelectEpisode: (e: EpisodeRecord) => void;
}

export function AnnotationPanel({ s, armed, setArmed, playhead, save, onSelectLabel, onSelectEpisode }: Props) {
  const [newCat, setNewCat] = useState('');
  const [ep, setEp] = useState({ name: '', startLabelId: '', endLabelId: '', notes: '' });
  const cat = (id: string) => s.categories.find((c) => c.id === id);
  const labels = [...s.labels].sort((a, b) => a.time - b.time);
  const labelText = (l: LabelRecord) => `${fmtTime(l.time)} ${cat(l.category)?.name ?? l.category}`;

  const addEpisode = () => {
    const a = s.labels.find((l) => l.id === ep.startLabelId);
    const b = s.labels.find((l) => l.id === ep.endLabelId);
    if (!a || !b || !ep.name.trim()) return;
    const [start, end] = a.time <= b.time ? [a.time, b.time] : [b.time, a.time];
    save({ episodes: [...s.episodes, { id: uid(), name: ep.name.trim(), startLabelId: a.id, endLabelId: b.id, start, end, notes: ep.notes }] });
    setEp({ name: '', startLabelId: '', endLabelId: '', notes: '' });
  };

  return (
    <div className="panel">
      <h3>Annotate (P1)</h3>
      <p className="hint">Arm a category, then click the timeline or use “Label at playhead”.</p>
      <div className="cats">
        {s.categories.map((c) => (
          <div key={c.id} className={`cat ${armed === c.id ? 'armed' : ''}`}>
            <input type="color" value={c.color} onChange={(e) => save({ categories: s.categories.map((x) => (x.id === c.id ? { ...x, color: e.target.value } : x)) })} />
            <button className="catname" onClick={() => setArmed(armed === c.id ? null : c.id)} title="arm for labelling">
              {c.name}
            </button>
            <button
              className="x"
              title="remove category"
              onClick={() => {
                if (s.labels.some((l) => l.category === c.id) && !confirm('Labels use this category. Remove anyway?')) return;
                if (armed === c.id) setArmed(null);
                save({ categories: s.categories.filter((x) => x.id !== c.id) });
              }}
            >
              ×
            </button>
          </div>
        ))}
      </div>
      <div className="row">
        <input placeholder="New category" value={newCat} onChange={(e) => setNewCat(e.target.value)} />
        <button
          disabled={!newCat.trim()}
          onClick={() => {
            save({ categories: [...s.categories, { id: uid(), name: newCat.trim(), color: '#64748b' }] });
            setNewCat('');
          }}
        >
          Add
        </button>
      </div>
      <button disabled={!armed} onClick={() => armed && save({ labels: [...s.labels, { id: uid(), time: +playhead.toFixed(1), category: armed, note: '' }] })}>
        Label at playhead ({fmtTime(playhead)})
      </button>

      <h4>Labels (r2)</h4>
      <ul className="labels">
        {labels.map((l) => (
          <li key={l.id}>
            <span className="dot" style={{ background: cat(l.category)?.color ?? '#999' }} />
            <button className="link" onClick={() => onSelectLabel(l)} title="select window from this label">
              {labelText(l)}
            </button>
            <input placeholder="note" value={l.note} onChange={(e) => save({ labels: s.labels.map((x) => (x.id === l.id ? { ...x, note: e.target.value } : x)) })} />
            <button className="x" onClick={() => save({ labels: s.labels.filter((x) => x.id !== l.id) })}>
              ×
            </button>
          </li>
        ))}
        {!labels.length && <li className="hint">No labels yet.</li>}
      </ul>

      <h3>Episodes (P2)</h3>
      <div className="episode-form">
        <input placeholder="Episode name" value={ep.name} onChange={(e) => setEp({ ...ep, name: e.target.value })} />
        <select value={ep.startLabelId} onChange={(e) => setEp({ ...ep, startLabelId: e.target.value })}>
          <option value="">from label…</option>
          {labels.map((l) => (
            <option key={l.id} value={l.id}>
              {labelText(l)}
            </option>
          ))}
        </select>
        <select value={ep.endLabelId} onChange={(e) => setEp({ ...ep, endLabelId: e.target.value })}>
          <option value="">to label…</option>
          {labels.map((l) => (
            <option key={l.id} value={l.id}>
              {labelText(l)}
            </option>
          ))}
        </select>
        <textarea placeholder="Notes" value={ep.notes} onChange={(e) => setEp({ ...ep, notes: e.target.value })} />
        <button disabled={!ep.name.trim() || !ep.startLabelId || !ep.endLabelId} onClick={addEpisode}>
          Add episode
        </button>
      </div>
      <ul className="episodes">
        {s.episodes.map((e) => (
          <li key={e.id}>
            <button className="link" onClick={() => onSelectEpisode(e)}>
              <b>{e.name}</b> {fmtTime(e.start)}–{fmtTime(e.end)}
            </button>
            <button className="x" onClick={() => save({ episodes: s.episodes.filter((x) => x.id !== e.id) })}>
              ×
            </button>
            {e.notes && <div className="hint">{e.notes}</div>}
          </li>
        ))}
      </ul>
    </div>
  );
}
