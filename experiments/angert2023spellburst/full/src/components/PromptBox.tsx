/**
 * Process 2 / 4 / 11 human specify: modification or extraction prompt.
 * Process 3: prompt autocomplete — debounced model suggestions the artist can select.
 */
import { useEffect, useRef, useState } from 'react';
import { api } from '../api.ts';

export type PromptMode = 'modify' | 'semantic' | 'extract';

interface Props {
  sourceCode: string;
  busy: boolean;
  onSubmit: (mode: PromptMode, prompt: string) => void;
}

const AUTOCOMPLETE_DELAY = 1200;

export function PromptBox({ sourceCode, busy, onSubmit }: Props) {
  const [mode, setMode] = useState<PromptMode>('modify');
  const [prompt, setPrompt] = useState('');
  const [suggestions, setSuggestions] = useState<string[]>([]);
  const [suggesting, setSuggesting] = useState(false);
  const [autoOn, setAutoOn] = useState(true);
  const abortRef = useRef<AbortController | null>(null);

  // Process 3: query the model while the artist writes (modification prompts only).
  useEffect(() => {
    setSuggestions([]);
    abortRef.current?.abort();
    if (!autoOn || mode === 'extract' || prompt.trim().length < 3) {
      setSuggesting(false);
      return;
    }
    const timer = setTimeout(() => {
      const ctrl = new AbortController();
      abortRef.current = ctrl;
      setSuggesting(true);
      api
        .autocomplete(sourceCode, prompt, ctrl.signal)
        .then((r) => !ctrl.signal.aborted && setSuggestions(r.suggestions))
        .catch(() => {})
        .finally(() => !ctrl.signal.aborted && setSuggesting(false));
    }, AUTOCOMPLETE_DELAY);
    return () => clearTimeout(timer);
  }, [prompt, mode, sourceCode, autoOn]);

  useEffect(() => () => abortRef.current?.abort(), []);

  // human select + tool_1 compose: append the chosen continuation to the prompt.
  const accept = (s: string) => {
    const cont = s.replace(/^\s+/, '');
    const joiner = /\s$/.test(prompt) || /^[,.;:!?]/.test(cont) ? '' : ' ';
    setPrompt(prompt + joiner + cont);
    setSuggestions([]);
  };

  const submit = () => {
    if (!prompt.trim() || busy) return;
    onSubmit(mode, prompt.trim());
    setPrompt('');
    setSuggestions([]);
  };

  return (
    <div className="prompt-box">
      <div className="segmented">
        <button className={mode === 'modify' ? 'on' : ''} onClick={() => setMode('modify')}>
          Modify
        </button>
        <button className={mode === 'semantic' ? 'on' : ''} onClick={() => setMode('semantic')}>
          Modify + semantic sliders
        </button>
        <button className={mode === 'extract' ? 'on' : ''} onClick={() => setMode('extract')}>
          Extract property
        </button>
      </div>
      <textarea
        value={prompt}
        placeholder={
          mode === 'extract'
            ? 'Property to isolate, e.g. "the color gradient of the background"'
            : 'Describe a change, e.g. "make the circles leave glowing trails"'
        }
        onChange={(e) => setPrompt(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Tab' && suggestions.length) {
            e.preventDefault();
            accept(suggestions[0]);
          } else if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
            submit();
          }
        }}
        rows={3}
      />
      {mode !== 'extract' && (
        <div className="suggestions">
          <label className="auto-toggle">
            <input type="checkbox" checked={autoOn} onChange={(e) => setAutoOn(e.target.checked)} /> autocomplete
          </label>
          {suggesting && <span className="muted">suggesting…</span>}
          {suggestions.map((s, i) => (
            <button key={i} className="chip" onClick={() => accept(s)} title={i === 0 ? 'Tab to accept' : ''}>
              …{s}
            </button>
          ))}
        </div>
      )}
      <button className="primary" disabled={!prompt.trim() || busy} onClick={submit}>
        {mode === 'extract' ? 'Extract into new sketch' : 'Generate new sketch'} <kbd>⌘↵</kbd>
      </button>
    </div>
  );
}
