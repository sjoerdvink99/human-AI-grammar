/**
 * Process 6 ([human specify] text_prompt_1), generate buttons for processes 7/8/9,
 * and the gallery of generated_image_* with Process 10's "Send to canvas".
 */
import type { GeneratedImage } from '../types';

interface Props {
  textPrompt: string;
  setTextPrompt: (s: string) => void;
  regionsCount: number;
  onImageFirst: () => void;
  onTextFirst: () => void;
  gallery: GeneratedImage[];
  onRegenerate: (g: GeneratedImage) => void;
  onReuse: (g: GeneratedImage) => void;
  onRemove: (g: GeneratedImage) => void;
}

const MODE_LABEL = { global: 'Image-first · global', local: 'Image-first · local', text: 'Text-first' } as const;

export function GeneratePanel(p: Props) {
  return (
    <aside className="panel generate-panel">
      <h2>Generate</h2>
      <label className="field">
        Text prompt <small>(details or overall style)</small>
        <textarea
          rows={3}
          value={p.textPrompt}
          placeholder="e.g. a cosy reading nook, warm watercolor style"
          onChange={(e) => p.setTextPrompt(e.target.value)}
        />
      </label>
      <div className="gen-buttons">
        <button className="primary" onClick={p.onImageFirst}>
          {p.regionsCount ? `Image-first (local · ${p.regionsCount} area${p.regionsCount > 1 ? 's' : ''})` : 'Image-first (global)'}
        </button>
        <button className="primary alt" onClick={p.onTextFirst} disabled={!p.textPrompt.trim()} title={p.textPrompt.trim() ? '' : 'Enter a text prompt first'}>
          Text-first
        </button>
      </div>
      <p className="hint">
        Image-first follows your composition; select areas with the Area tool to regenerate only those. Text-first draws mainly from
        the text, borrowing colours and shapes from the canvas. Generation can take a minute.
      </p>

      <div className="gallery">
        {p.gallery.length === 0 && <div className="empty">Generated images appear here.</div>}
        {p.gallery.map((g) => (
          <div key={g.id} className={`gen-card ${g.status}`}>
            <div className="gen-head">
              <span className={`badge ${g.mode}`}>{MODE_LABEL[g.mode]}</span>
              {g.text_prompt && <span className="gen-prompt" title={g.text_prompt}>“{g.text_prompt}”</span>}
            </div>
            <div className="gen-image">
              {g.status === 'pending' && <div className="spinner">Generating…</div>}
              {g.status === 'error' && <div className="error">{g.error}</div>}
              {g.status === 'done' && g.png && <img src={g.png} alt="generated" />}
            </div>
            <details className="controls">
              <summary>Model inputs</summary>
              <div className="control-strip">
                {Object.entries(g.controls).map(([k, v]) =>
                  v ? (
                    <figure key={k}>
                      <img src={v} alt={k} />
                      <figcaption>{k}</figcaption>
                    </figure>
                  ) : null,
                )}
              </div>
            </details>
            <div className="gen-actions">
              <button onClick={() => p.onReuse(g)} disabled={g.status !== 'done'} className="primary">Send to canvas</button>
              <button onClick={() => p.onRegenerate(g)} disabled={g.status === 'pending'}>Regenerate</button>
              {g.png && (
                <a href={g.png} download={`generated-${g.id}.png`} className="button">Download</a>
              )}
              <button onClick={() => p.onRemove(g)} disabled={g.status === 'pending'}>✕</button>
            </div>
          </div>
        ))}
      </div>
    </aside>
  );
}
