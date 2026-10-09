import { useState } from 'react';
import { splitKeywords } from '../lib/prompt';
import type { HistoryRecord } from '../types';

interface Props {
  rawPrompt: string; // r1
  setRawPrompt: (v: string) => void;
  onStart: () => void;
  draft: string; // r2 being edited -> r2_2
  setDraft: (v: string) => void;
  current?: HistoryRecord;
  onRegenerate: (keepSeed: boolean) => void;
  onExplore: (keyword: string) => void; // process 3 human select (r12)
  busy: boolean;
}

/** Process 1 entry (r1), process 5 human modify (r2 -> r2_2), and keyword chips for process 3's selection. */
export function PromptPanel({ rawPrompt, setRawPrompt, onStart, draft, setDraft, current, onRegenerate, onExplore, busy }: Props) {
  const [keepSeed, setKeepSeed] = useState(true);
  const keywords = splitKeywords(draft);
  const changed = !!current && draft.trim() !== current.prompt;

  return (
    <div className="panel">
      <h2>1 · Your idea</h2>
      <textarea
        rows={2}
        placeholder="Describe the image you want, e.g. “a cat reading by a window on a rainy day”"
        value={rawPrompt}
        onChange={(e) => setRawPrompt(e.target.value)}
      />
      <button className="primary" disabled={busy || !rawPrompt.trim()} onClick={onStart}>
        Refine prompt &amp; generate
      </button>

      <h2>2 · Prompt</h2>
      <p className="hint">The refined prompt. Edit it directly, or add modifiers from the tabs below; then regenerate.</p>
      <textarea rows={4} value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="subject, modifier, modifier, …" />
      <div className="chips">
        {keywords.map((k, i) => (
          <button key={k + i} className={`chip ${i === 0 ? 'subject' : ''}`} title="Explore alternatives for this keyword" onClick={() => onExplore(k)}>
            {k}
          </button>
        ))}
      </div>
      <div className="row">
        <button className="primary" disabled={busy || !keywords.length} onClick={() => onRegenerate(keepSeed)}>
          {changed ? 'Regenerate with edited prompt' : 'Regenerate'}
        </button>
        <label className="check">
          <input type="checkbox" checked={keepSeed} onChange={(e) => setKeepSeed(e.target.checked)} /> keep seed{current ? ` (${current.seed})` : ''}
        </label>
      </div>
    </div>
  );
}
