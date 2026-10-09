import { useState, type ReactNode } from 'react';
import { EMOTIONS, type Emotion } from './types';

export type Who = 'dreamer' | 'guide' | 'model_1' | 'model_2' | 'tool';
const WHO_LABEL: Record<Who, string> = {
  dreamer: 'Dreamer',
  guide: 'Guide',
  model_1: 'AI · writer',
  model_2: 'AI · illustrator',
  tool: 'Tool',
};

export function Actor({ who }: { who: Who }) {
  return <span className={`actor actor-${who}`}>{WHO_LABEL[who]}</span>;
}

/** One transformation in the design, rendered as a titled step with its actor. */
export function Step({
  who,
  op,
  title,
  children,
  done,
}: {
  who: Who;
  op: string;
  title: string;
  children: ReactNode;
  done?: boolean;
}) {
  return (
    <div className={`step ${done ? 'step-done' : ''}`}>
      <div className="step-head">
        <Actor who={who} />
        <span className="op">{op}</span>
        <h3>{title}</h3>
        {done && <span className="check">✓</span>}
      </div>
      <div className="step-body">{children}</div>
    </div>
  );
}

/** Wraps a generative (~) call with loading and error state. */
export function useAsync() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };
  return { busy, error, run };
}

export function GenButton({
  busy,
  onClick,
  disabled,
  label,
  regenerate,
}: {
  busy: boolean;
  onClick: () => void;
  disabled?: boolean;
  label: string;
  regenerate?: boolean;
}) {
  return (
    <button className={regenerate ? 'secondary' : 'primary'} onClick={onClick} disabled={busy || disabled}>
      {busy ? <Spinner /> : regenerate ? '↻ ' : '✦ '}
      {busy ? 'Working…' : regenerate ? `Regenerate ${label}` : label}
    </button>
  );
}

export const Spinner = () => <span className="spinner" aria-hidden />;

export const ErrorNote = ({ error }: { error: string | null }) =>
  error ? <div className="error">⚠ {error}</div> : null;

export function EmotionPicker({ value, onChange }: { value: Emotion[]; onChange: (v: Emotion[]) => void }) {
  return (
    <div className="chips">
      {EMOTIONS.map((e) => {
        const on = value.includes(e);
        return (
          <button
            key={e}
            className={`chip emotion-${e} ${on ? 'on' : ''}`}
            aria-pressed={on}
            onClick={() => onChange(on ? value.filter((x) => x !== e) : [...value, e])}
          >
            {e}
          </button>
        );
      })}
    </div>
  );
}

export function Svg({ svg, className }: { svg: string; className?: string }) {
  // svg is sanitized server-side (server/svg.ts)
  return <div className={`svg ${className ?? ''}`} dangerouslySetInnerHTML={{ __html: svg }} />;
}

export function Locked({ children }: { children: ReactNode }) {
  return <div className="locked">🔒 {children}</div>;
}
