import { useState } from 'react';
import type { Note } from '../../shared/types.ts';
import { PianoRoll } from './PianoRoll.tsx';
import { playVoices, stopPlayback } from '../audio.ts';

export interface DetailItem {
  id: string;
  title: string;
  facts: [string, string][];
  voices: Note[][];
  length: number;
  ghost?: Note[];
  color?: string;
}

interface Props {
  items: DetailItem[];
  marked: Set<string>;
  onToggleMark: (id: string) => void;
  onRemove: (id: string) => void;
  showGhostLabel?: string;
}

/** detail_view / polyphonic_detail_view: piano rolls of the selected samples with play and mark controls. */
export function DetailView({ items, marked, onToggleMark, onRemove, showGhostLabel }: Props) {
  const [playing, setPlaying] = useState<string | null>(null);
  const [ghost, setGhost] = useState(true);
  const shown = items.slice(0, 30);
  return (
    <div className="detail-view">
      <div className="detail-head">
        <strong>Selected ({items.length})</strong>
        {showGhostLabel && (
          <label className="small">
            <input type="checkbox" checked={ghost} onChange={(e) => setGhost(e.target.checked)} /> overlay {showGhostLabel}
          </label>
        )}
      </div>
      {items.length === 0 && <p className="muted">Brush or click samples in the overview to inspect them here.</p>}
      {items.length > shown.length && <p className="muted small">Showing first {shown.length}.</p>}
      {shown.map((it) => (
        <div key={it.id} className={`detail-card ${marked.has(it.id) ? 'marked' : ''}`}>
          <div className="detail-card-head">
            {it.color && <span className="swatch" style={{ background: it.color }} />}
            <strong>{it.title}</strong>
            <span className="spacer" />
            <button
              className="icon"
              title={playing === it.id ? 'Stop' : 'Play'}
              onClick={() => {
                if (playing === it.id) {
                  stopPlayback();
                  setPlaying(null);
                } else {
                  setPlaying(it.id);
                  playVoices(it.voices, undefined, () => setPlaying((p) => (p === it.id ? null : p)));
                }
              }}
            >
              {playing === it.id ? '■' : '▶'}
            </button>
            <button className={`icon mark ${marked.has(it.id) ? 'on' : ''}`} title="Mark as suitable motif" onClick={() => onToggleMark(it.id)}>
              {marked.has(it.id) ? '★' : '☆'}
            </button>
            <button className="icon" title="Remove from selection" onClick={() => onRemove(it.id)}>
              ×
            </button>
          </div>
          <PianoRoll voices={it.voices} length={it.length} ghost={ghost ? it.ghost : undefined} width={330} height={110} colors={it.voices.length === 1 && it.color ? [it.color] : undefined} />
          <div className="facts">
            {it.facts.map(([k, v]) => (
              <span key={k}>
                <em>{k}</em> {v}
              </span>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}
