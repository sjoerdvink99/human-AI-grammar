/** saved_clips -> [human select] -> selected_clips; starts process 2. */
import type { Clip } from '../types';

interface Props {
  clips: Clip[];
  selected: Set<string>;
  onToggle: (id: string) => void;
  onDelete: (id: string) => void;
  onGenerate: () => void;
  onShowInReader: (c: Clip) => void;
  running: boolean;
}

export function ClipsPanel({ clips, selected, onToggle, onDelete, onGenerate, onShowInReader, running }: Props) {
  return (
    <div className="clips">
      <div className="sub-head">
        <h3>Saved clips</h3>
        <button disabled={!selected.size || running} onClick={onGenerate} title="Generate research threads from the selected clips">
          {running ? 'Generating…' : `Generate threads (${selected.size})`}
        </button>
      </div>
      {!clips.length && <p className="hint">No clips yet. Highlight a citing passage in the reader and save it.</p>}
      <ul>
        {clips.map((c) => (
          <li key={c.id} className={selected.has(c.id) ? 'clip selected' : 'clip'}>
            <input type="checkbox" checked={selected.has(c.id)} onChange={() => onToggle(c.id)} aria-label="select clip" />
            <div className="clip-body" onClick={() => onToggle(c.id)}>
              <p>{c.text}</p>
              <small>
                <a
                  href="#"
                  onClick={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    onShowInReader(c);
                  }}
                >
                  {c.paperTitle.slice(0, 60)}
                </a>
                {c.page ? ` · p. ${c.page}` : ''} · cites {c.markers.join(' ')}
              </small>
            </div>
            <button className="icon" title="Delete clip" onClick={() => onDelete(c.id)}>
              ×
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
