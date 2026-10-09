import { useState, type ReactNode } from 'react';
import type { Db, Item, Sound } from '../shared/types.ts';

export function Bar({ value, max = 1, label, title }: { value: number; max?: number; label?: string; title?: string }) {
  const pct = Math.max(0, Math.min(100, (value / max) * 100));
  return (
    <div className="bar" title={title ?? String(value)}>
      {label && <span className="bar-label">{label}</span>}
      <span className="bar-track">
        <span className="bar-fill" style={{ width: pct + '%' }} />
      </span>
      <span className="bar-value">{Number.isInteger(value) ? value : value.toFixed(2)}</span>
    </div>
  );
}

export function ChipsEditor({
  value,
  onChange,
  suggestions = [],
  placeholder = 'add label, Enter',
  highlight,
}: {
  value: string[];
  onChange: (v: string[]) => void;
  suggestions?: string[];
  placeholder?: string;
  highlight?: (l: string) => string | undefined;
}) {
  const [text, setText] = useState('');
  const listId = 'sugg-' + suggestions.length;
  const add = () => {
    const t = text.trim();
    if (t && !value.includes(t)) onChange([...value, t]);
    setText('');
  };
  return (
    <div className="chips">
      {value.map((l) => (
        <span key={l} className={'chip ' + (highlight?.(l) ?? '')}>
          {l}
          <button aria-label={'remove ' + l} onClick={() => onChange(value.filter((x) => x !== l))}>×</button>
        </span>
      ))}
      <input
        value={text}
        list={listId}
        placeholder={placeholder}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ',') {
            e.preventDefault();
            add();
          } else if (e.key === 'Backspace' && !text && value.length) onChange(value.slice(0, -1));
        }}
        onBlur={add}
      />
      <datalist id={listId}>
        {suggestions.map((s) => (
          <option key={s} value={s} />
        ))}
      </datalist>
    </div>
  );
}

export function Step({ id, title, children, actor }: { id: string; title: string; actor: string; children?: ReactNode }) {
  return (
    <section className="step">
      <h3>
        <code className={'actor actor-' + actor.split(' ')[0].replace(/_\d+$/, '')}>[{actor}]</code> {title}
        <small>{id}</small>
      </h3>
      {children}
    </section>
  );
}

export function useAsync() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const run = async <T,>(fn: () => Promise<T>): Promise<T | undefined> => {
    setBusy(true);
    setError('');
    try {
      return await fn();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };
  return { busy, error, run };
}

export const ErrorLine = ({ error }: { error: string }) => (error ? <p className="error">{error}</p> : null);

/** r6 pool used by processes 3 and 6: processed sounds not discarded by the curator. */
export function soundPool(db: Db): Sound[] {
  const discarded = new Set(db.selections.filter((s) => s.decision === 'discard').map((s) => s.soundId));
  return db.sounds.filter((s) => !discarded.has(s.id));
}

export function TargetHeader({ db, modality, id }: { db: Db; modality: 'image' | 'sound'; id: string }) {
  if (modality === 'image') {
    const it = db.items.find((i) => i.id === id) as Item | undefined;
    if (!it) return <span>{id}</span>;
    return (
      <div className="target">
        <img src={it.image} alt={it.record.title} />
        <span>{it.record.title}</span>
      </div>
    );
  }
  // Processes 3 and 6 work from r6 alone: the sound is shown without its source image or title.
  const s = db.sounds.find((x) => x.id === id);
  if (!s) return <span>{id}</span>;
  return (
    <div className="target">
      <audio controls src={s.file} preload="none" />
      <span>Sound {s.id.slice(-5)}</span>
    </div>
  );
}
