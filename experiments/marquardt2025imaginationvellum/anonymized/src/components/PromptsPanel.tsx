// Process 1 [human specify] → r2* (content prompts) + r3* (style prompts); process 13 [model_2 expand]~ → r50.
import { useState } from 'react';
import { expandPrompts } from '../api.ts';

function PromptList({ title, hint, items, onChange, placeholder }: { title: string; hint: string; items: string[]; onChange: (l: string[]) => void; placeholder: string }) {
  const [text, setText] = useState('');
  const add = () => { const t = text.trim(); if (t) { onChange([...items, t]); setText(''); } };
  return (
    <div className="prompt-list">
      <h4>{title} <span className="muted">{hint}</span></h4>
      <ul>
        {items.map((p, i) => (
          <li key={i}>
            <input value={p} onChange={(e) => onChange(items.map((x, j) => (j === i ? e.target.value : x)))} onBlur={() => onChange(items.filter((x) => x.trim()))} />
            <button className="icon" title="Remove" onClick={() => onChange(items.filter((_, j) => j !== i))}>×</button>
          </li>
        ))}
      </ul>
      <div className="row">
        <input value={text} placeholder={placeholder} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && add()} />
        <button onClick={add}>Add</button>
      </div>
    </div>
  );
}

interface Props {
  contentPrompts: string[];
  stylePrompts: string[];
  setPrompts: (which: 'contentPrompts' | 'stylePrompts', list: string[]) => void;
  expandedPrompt: string;
  setExpanded: (s: string) => void;
}

export function PromptsPanel({ contentPrompts, stylePrompts, setPrompts, expandedPrompt, setExpanded }: Props) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const expand = async () => {
    setBusy(true); setError('');
    try { setExpanded(await expandPrompts(contentPrompts, stylePrompts)); } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  };
  return (
    <section className="panel">
      <h3>Prompts</h3>
      <PromptList title="Content" hint="(r2) what to show" items={contentPrompts} onChange={(l) => setPrompts('contentPrompts', l)} placeholder="e.g. a lighthouse on a cliff" />
      <PromptList title="Style" hint="(r3) how it looks" items={stylePrompts} onChange={(l) => setPrompts('stylePrompts', l)} placeholder="e.g. warm risograph print" />
      <div className="row">
        <button onClick={expand} disabled={busy || (!contentPrompts.length && !stylePrompts.length)}>{busy ? 'Expanding…' : expandedPrompt ? 'Expand again' : 'Expand prompts'}</button>
      </div>
      {error && <p className="error">{error}</p>}
      {expandedPrompt && (
        <div className="expanded">
          <h4>Expanded prompt <span className="muted">(r50, model_2)</span></h4>
          <p>{expandedPrompt}</p>
          <button className="small" onClick={() => navigator.clipboard?.writeText(expandedPrompt)}>Copy</button>
        </div>
      )}
    </section>
  );
}
