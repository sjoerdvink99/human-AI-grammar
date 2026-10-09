import { useEffect, useState } from 'react';
import { api } from '../api';
import { svgDataUrl } from '../lib/attention';
import { splitKeywords } from '../lib/prompt';
import type { PromptRecord } from '../types';

/**
 * Process 4: human specify (r18* search terms) -> tool_1 match (r19* images + r20* prompts)
 * -> human select (r21 image) -> tool_1 extract (r22 its prompt) -> human select (r23* keywords) -> tool_1 modify.
 */
export function GalleryPanel({ onApply }: { onApply: (keywords: string[]) => void }) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<PromptRecord[]>([]);
  const [chosen, setChosen] = useState<PromptRecord | null>(null); // r21
  const [picked, setPicked] = useState<string[]>([]); // r23*
  const [error, setError] = useState<string | null>(null);

  const search = (q: string) => {
    const terms = q.split(',').map((t) => t.trim()).filter(Boolean); // r18*
    api.search(terms).then((r) => {
      setResults(r.results);
      setChosen(null);
    }, (e) => setError(e.message));
  };
  useEffect(() => search(''), []);

  const keywords = chosen ? splitKeywords(chosen.prompt) : []; // r22
  const toggle = (k: string) => setPicked((p) => (p.includes(k) ? p.filter((x) => x !== k) : [...p, k]));

  return (
    <div className="panel">
      <form className="row" onSubmit={(e) => { e.preventDefault(); search(query); }}>
        <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="search terms, comma-separated (e.g. fox, watercolor)" />
        <button type="submit">Search</button>
      </form>
      {error && <p className="error">{error}</p>}
      {chosen && (
        <div className="chosen">
          <div className="row">
            {chosen.svg && <img src={svgDataUrl(chosen.svg)} alt={chosen.prompt} width={96} height={96} />}
            <div>
              <p className="hint">Pick keywords from this prompt:</p>
              <div className="chips">
                {keywords.map((k) => (
                  <button key={k} className={`chip ${picked.includes(k) ? 'selected' : ''}`} onClick={() => toggle(k)}>{k}</button>
                ))}
              </div>
            </div>
          </div>
          <div className="row">
            <button className="primary" disabled={!picked.length} onClick={() => { onApply(picked); setPicked([]); }}>
              Add {picked.length || ''} to prompt
            </button>
            <button className="link" onClick={() => setChosen(null)}>back to results</button>
          </div>
        </div>
      )}
      <div className="gallery">
        {results.length === 0 && <p className="hint">No matching prompts.</p>}
        {results.map((r) => (
          <button key={r.id} className={`tile ${chosen?.id === r.id ? 'selected' : ''}`} onClick={() => { setChosen(r); setPicked([]); }} title={r.prompt}>
            {r.svg ? <img src={svgDataUrl(r.svg)} alt="" /> : <div className="noimg">no image</div>}
            <span>{r.prompt}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
