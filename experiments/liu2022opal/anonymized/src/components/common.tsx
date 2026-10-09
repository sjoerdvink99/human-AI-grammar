import { useState, type ReactNode } from 'react';
import { useStore } from '../store.ts';
import { STYLE_AXES } from '../../shared/types.ts';
import { MAX_BATCH } from '../lib/compose.ts';

/** Run an async action with loading + error state (handling for generative `~` steps). */
export function useAsync() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (e: any) {
      setError(String(e?.message ?? e));
    } finally {
      setBusy(false);
    }
  };
  return { busy, error, run };
}

export const ErrorText = ({ error }: { error: string | null }) => (error ? <div className="error">{error}</div> : null);

export const Spinner = () => <span className="spinner" aria-label="loading" />;

/** r8 editor: modifiers the human curates; active ones are combined into prompts. */
export function ModifierEditor() {
  const modifiers = useStore((s) => s.modifiers);
  const setModifiers = useStore((s) => s.setModifiers);
  const [draft, setDraft] = useState('');
  const add = () => {
    const t = draft.trim();
    if (t && !modifiers.some((m) => m.text === t)) setModifiers([...modifiers, { text: t, active: true }]);
    setDraft('');
  };
  return (
    <div className="modifiers">
      <div className="chips">
        {modifiers.map((m, i) => (
          <span key={m.text} className={`chip ${m.active ? 'on' : ''}`}>
            <button
              className="chip-label"
              title={m.active ? 'Active — click to disable' : 'Inactive — click to enable'}
              onClick={() => setModifiers(modifiers.map((x, j) => (j === i ? { ...x, active: !x.active } : x)))}
            >
              {m.text}
            </button>
            <button className="chip-x" title="Remove" onClick={() => setModifiers(modifiers.filter((_, j) => j !== i))}>
              ×
            </button>
          </span>
        ))}
      </div>
      <div className="row">
        <input
          value={draft}
          placeholder="Add a modifier, e.g. 'linocut print'"
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && add()}
        />
        <button onClick={add} disabled={!draft.trim()}>
          Add
        </button>
      </div>
    </div>
  );
}

export const activeModifiers = (m: { text: string; active: boolean }[]) => m.filter((x) => x.active).map((x) => x.text);

/** Button that sends composed prompts to model_3; shows how many will be generated and the prompts on hover. */
export function GenerateButton({
  prompts,
  source,
  label = 'Generate images',
  mode,
}: {
  prompts: string[];
  source: string;
  label?: string;
  mode?: 'prompt' | 'passage';
}) {
  const generate = useStore((s) => s.generateImages);
  const [sent, setSent] = useState<number | null>(null);
  const n = Math.min(prompts.length, MAX_BATCH);
  return (
    <div className="gen">
      <button
        className="primary"
        disabled={!prompts.length}
        title={prompts.slice(0, MAX_BATCH).join('\n')}
        onClick={() => {
          setSent(generate(prompts, source, mode));
          setTimeout(() => setSent(null), 2500);
        }}
      >
        {label}
        {prompts.length ? ` (${n})` : ''}
      </button>
      {prompts.length > MAX_BATCH && <span className="hint">first {MAX_BATCH} of {prompts.length} prompts</span>}
      {sent !== null && <span className="hint ok">{sent} sent to the moodboard →</span>}
    </div>
  );
}

/** numeric style vector shown as bars (r25, r27, r31). */
export function VectorBars({ vector, compact }: { vector: number[]; compact?: boolean }) {
  return (
    <div className={`bars ${compact ? 'compact' : ''}`}>
      {vector.map((v, i) => (
        <div key={i} className="bar" title={`${STYLE_AXES[i]}: ${v.toFixed(2)}`}>
          <div className="fill" style={{ height: `${Math.round(v * 100)}%` }} />
          {!compact && <span className="axis">{STYLE_AXES[i].split(' ')[0]}</span>}
        </div>
      ))}
    </div>
  );
}

/** A collection of text items with checkboxes (human select → selection collection). */
export function CheckList({
  items,
  checked,
  onToggle,
  render,
}: {
  items: string[];
  checked: string[];
  onToggle: (s: string) => void;
  render?: (s: string) => ReactNode;
}) {
  return (
    <ul className="checklist">
      {items.map((it) => (
        <li key={it} className={checked.includes(it) ? 'checked' : ''}>
          <label>
            <input type="checkbox" checked={checked.includes(it)} onChange={() => onToggle(it)} />
            <span>{it}</span>
          </label>
          {render?.(it)}
        </li>
      ))}
    </ul>
  );
}
