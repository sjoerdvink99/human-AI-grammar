// `modification_prompt: instruction language` with P3 autocomplete:
// [tool_1 compose] autocomplete_request → [model generate]~ prompt_suggestions* → [human select] → [tool_1 compose] modification_prompt_2
import { useEffect, useRef, useState } from 'react';
import * as api from '../api';

interface Props {
  value: string;
  onChange: (v: string) => void;
  code: string;
  placeholder?: string;
  autocomplete?: boolean;
  onSubmit?: () => void;
  disabled?: boolean;
}

const DEBOUNCE_MS = 1200;

export default function PromptInput({ value, onChange, code, placeholder, autocomplete = false, onSubmit, disabled }: Props) {
  const [suggestions, setSuggestions] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [auto, setAuto] = useState(true);
  const abortRef = useRef<AbortController | null>(null);
  const skipNext = useRef(false);

  const request = async (prompt: string) => {
    abortRef.current?.abort();
    const ac = new AbortController();
    abortRef.current = ac;
    setLoading(true);
    setError(null);
    try {
      const r = await api.autocomplete({ code, prompt }, ac.signal);
      if (!ac.signal.aborted) setSuggestions(r.suggestions);
    } catch (e) {
      if (!ac.signal.aborted) setError((e as Error).message);
    } finally {
      if (!ac.signal.aborted) setLoading(false);
    }
  };

  // Trigger: the user pauses typing (≥ 4 characters) with auto-suggest on, or presses "Suggest".
  useEffect(() => {
    if (!autocomplete || !auto) return;
    if (skipNext.current) {
      skipNext.current = false;
      return;
    }
    setSuggestions([]);
    if (value.trim().length < 4) return;
    const t = setTimeout(() => request(value), DEBOUNCE_MS);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value, auto, autocomplete]);

  useEffect(() => () => abortRef.current?.abort(), []);

  /** [tool_1 compose]: modification_prompt_1 + selected_suggestion_1 → modification_prompt_2 */
  const accept = (s: string) => {
    const base = value.replace(/\s+$/, '');
    const joiner = base === '' || /[\s(]$/.test(value) || /^[,.;:!?)]/.test(s) ? '' : ' ';
    skipNext.current = true;
    onChange(base + joiner + s);
    setSuggestions([]);
  };

  return (
    <div className="prompt-input">
      <textarea
        value={value}
        placeholder={placeholder}
        disabled={disabled}
        rows={2}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Tab' && suggestions.length) {
            e.preventDefault();
            accept(suggestions[0]);
          } else if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
            e.preventDefault();
            onSubmit?.();
          } else if (e.key === 'Escape') setSuggestions([]);
        }}
      />
      {autocomplete && (
        <div className="suggest-bar">
          <label className="small">
            <input type="checkbox" checked={auto} onChange={(e) => setAuto(e.target.checked)} /> auto-suggest
          </label>
          <button className="link" disabled={loading || disabled} onClick={() => request(value)}>
            ✨ Suggest
          </button>
          {loading && (
            <span className="small muted">
              <span className="spinner" /> thinking…
            </span>
          )}
          {error && <span className="small err">{error}</span>}
        </div>
      )}
      {suggestions.length > 0 && (
        <ul className="suggestions" aria-label="prompt suggestions">
          {suggestions.map((s, i) => (
            <li key={i}>
              <button onClick={() => accept(s)} title={i === 0 ? 'Tab to accept' : undefined}>
                <span className="muted">{value.trim().slice(-24)}</span> <b>{s}</b>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
