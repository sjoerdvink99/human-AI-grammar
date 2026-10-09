// Process 7: select a generated image (r29) and a prompt phrase (r30) → patches (r31) → vectors (r32)
// → similarity (r33) → heatmap (r34) → edit prompt (r18_2) → regenerate (loop back to r18 + r19).
import { useState } from 'react';
import type { AttributionResult } from '../../../shared/types';
import { post } from '../api';
import { useStore } from '../store';
import { generateFromAttribution } from './StudioPanel';

export function AttributionView() {
  const { ws, attributionFor, setAttribution, run, busy } = useStore();
  const round = ws?.rounds.find((r) => r.id === attributionFor?.roundId);
  const [phrase, setPhrase] = useState('');
  const [result, setResult] = useState<(AttributionResult & { phrase: string }) | null>(null);
  const [edited, setEdited] = useState(round?.prompt ?? '');
  const [showPatches, setShowPatches] = useState(false);
  if (!ws || !attributionFor || !round) return null;

  const onMouseUp = () => {
    const s = window.getSelection()?.toString().trim();
    if (s) setPhrase(s);
  };

  const words = round.prompt.split(/(\s+)/);
  const toggleWord = (w: string) => setPhrase((p) => (p.split(' ').includes(w) ? p.split(' ').filter((x) => x !== w).join(' ') : `${p} ${w}`.trim()));

  const analyse = async () => {
    const r = await run('tool_4 decompose → model_6 translate → tool_4 evaluate', `Locating “${phrase}” in the image…`, () =>
      post<AttributionResult>('/api/p7/attribution', { image: attributionFor.image, phrase }),
    );
    if (r) setResult({ ...r, phrase });
  };

  const regenerate = async () => {
    if (!generateFromAttribution) return;
    setAttribution(null);
    await generateFromAttribution(edited.trim()); // r18_2 → model_5 generate → new round
  };

  return (
    <div className="modal-backdrop" onClick={() => setAttribution(null)}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <header className="row">
          <h2>Inspect prompt ↔ image</h2>
          <span className="spacer" />
          <button className="ghost" onClick={() => setAttribution(null)}>Close</button>
        </header>
        <div className="attr-body">
          <div className="attr-image">
            <div className="heat-wrap">
              <img src={attributionFor.image} alt="selected generated" />
              {result && (
                <svg className="heat" viewBox={`0 0 ${result.grid} ${result.grid}`} preserveAspectRatio="none">
                  {result.heat.map((h, i) => (
                    <rect key={i} x={i % result.grid} y={Math.floor(i / result.grid)} width={1} height={1} fill={`rgba(20,20,30,${((1 - h) * 0.7).toFixed(2)})`} stroke={h > 0.75 ? '#ff9100' : 'rgba(255,255,255,0.35)'} strokeWidth={h > 0.75 ? 0.04 : 0.01}>
                      <title>similarity {result.scores[i].toFixed(2)}</title>
                    </rect>
                  ))}
                </svg>
              )}
            </div>
            {result && (
              <p className="small muted">
                Heatmap for “{result.phrase}”: bright, outlined cells match the phrase best; dimmed cells least (cosine {Math.min(...result.scores).toFixed(2)}–{Math.max(...result.scores).toFixed(2)}).{' '}
                <button className="ghost small" onClick={() => setShowPatches((s) => !s)}>{showPatches ? 'Hide' : 'Show'} patches</button>
              </p>
            )}
            {result && showPatches && (
              <div className="patches" style={{ gridTemplateColumns: `repeat(${result.grid}, 1fr)` }}>
                {result.patches.map((p, i) => <figure key={p}><img src={p} alt={`patch ${i}`} /><figcaption>{result.scores[i].toFixed(2)}</figcaption></figure>)}
              </div>
            )}
          </div>
          <div className="attr-text">
            <h4>1. Select a phrase in the prompt</h4>
            <p className="prompt-select" onMouseUp={onMouseUp}>
              {words.map((w, i) => (/\s+/.test(w) ? w : <span key={i} className={phrase.split(' ').includes(w) ? 'hl' : ''} onDoubleClick={() => toggleWord(w)}>{w}</span>))}
            </p>
            <p className="small muted">Drag to select text, or double-click words to toggle them.</p>
            <div className="row">
              <input value={phrase} onChange={(e) => setPhrase(e.target.value)} placeholder="selected phrase" />
              <button className="primary" disabled={!phrase.trim() || !!busy} onClick={analyse}>Show heatmap</button>
            </div>
            <h4>2. Edit the prompt and regenerate</h4>
            <textarea rows={5} value={edited} onChange={(e) => setEdited(e.target.value)} />
            <div className="row">
              <span className="spacer" />
              <button className="primary" disabled={!edited.trim() || !!busy} onClick={regenerate}>Regenerate</button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
