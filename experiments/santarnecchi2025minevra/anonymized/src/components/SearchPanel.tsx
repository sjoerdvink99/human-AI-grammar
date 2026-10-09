import { useState } from 'react';
import type { Category, LibraryHit, Model3D, Scene } from '../../shared/types';
import { tool1ComposeQuery } from '../../shared/tools';
import { tool4Fetch, tool4Search } from '../api';
import { renderThumbnail } from '../lib/three';

type Thumb = LibraryHit & { thumbnail: string };

/**
 * Process 3:
 * r2+r3+r4 -[tool_1 compose]-> r10 -[tool_4 execute]-> r11* -[human select]-> r12
 * -[tool_4 execute]-> r13 -[tool_3 compose]-> r14_1 (handled by onPlace)
 */
export function SearchPanel({
  utterance,
  category,
  scene,
  onPlace,
}: {
  utterance: string;
  category: Category;
  scene: Scene;
  onPlace: (model: Model3D) => void;
}) {
  const [query, setQuery] = useState<string | null>(null); // r10
  const [hits, setHits] = useState<Thumb[] | null>(null); // r11*
  const [chosen, setChosen] = useState<string | null>(null); // r12
  const [status, setStatus] = useState<'idle' | 'searching' | 'fetching' | 'error'>('idle');
  const [error, setError] = useState('');
  const [lastPlaced, setLastPlaced] = useState<string | null>(null);

  const search = async () => {
    const q = tool1ComposeQuery(utterance, category, scene);
    setQuery(q);
    setChosen(null);
    setLastPlaced(null);
    setStatus('searching');
    try {
      const res = await tool4Search(q);
      setHits(res.map((h) => ({ ...h, thumbnail: renderThumbnail(h.model) })));
      setStatus('idle');
    } catch (e) {
      setError((e as Error).message);
      setStatus('error');
    }
  };

  const select = async (hit: Thumb) => {
    setChosen(hit.id); // r12
    setStatus('fetching');
    try {
      const model = await tool4Fetch(hit.id); // r13
      onPlace(model); // [tool_3 compose]
      setLastPlaced(hit.name);
      setStatus('idle');
    } catch (e) {
      setError((e as Error).message);
      setStatus('error');
    }
  };

  return (
    <div className="flow">
      <button className="primary" disabled={!utterance} onClick={search}>
        Search library
      </button>
      {!utterance && <p className="muted small">Speak a request first.</p>}
      {query && (
        <details className="composed" open>
          <summary>Composed query</summary>
          <pre>{query}</pre>
        </details>
      )}
      {status === 'searching' && <p><span className="spinner" /> searching…</p>}
      {status === 'error' && <p className="error">{error}</p>}
      {hits && (
        <>
          <h3>
            Results <span className="muted small">— {hits.length ? 'pick one to add it' : 'nothing matched; try other words or a different category'}</span>
          </h3>
          <div className="grid">
            {hits.map((h) => (
              <div key={h.id} className={`tile ${chosen === h.id ? 'selected' : ''}`}>
                <button className="tile-img" disabled={status === 'fetching'} onClick={() => select(h)} title={`Add “${h.name}”`}>
                  <img src={h.thumbnail} alt={h.name} />
                </button>
                <div className="tile-foot">
                  <span>{h.name}</span>
                  <span className="muted small">{h.category}</span>
                </div>
              </div>
            ))}
          </div>
          {lastPlaced && <p className="small">✓ Added “{lastPlaced}” to the scene. Drag it into place on the right.</p>}
        </>
      )}
    </div>
  );
}
