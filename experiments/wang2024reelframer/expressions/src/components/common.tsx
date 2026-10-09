import { useState, type ReactNode } from "react";
import type { GeneratedImage } from "../../shared/types";

/** Tracks a running generative step: busy flag + error message. */
export function useStep() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return { busy, error, run };
}

export function Status({ busy, error, label }: { busy: boolean; error: string | null; label: string }) {
  if (busy)
    return (
      <div className="status busy">
        <span className="spinner" /> {label}
      </div>
    );
  if (error) return <div className="status error">⚠ {error}</div>;
  return null;
}

export function Card({ title, step, children, actions }: { title: string; step: string; children: ReactNode; actions?: ReactNode }) {
  return (
    <section className="card">
      <header>
        <span className="step-tag">{step}</span>
        <h2>{title}</h2>
        <div className="spacer" />
        {actions}
      </header>
      {children}
    </section>
  );
}

/** Editable list of strings (used by the premise and visual-detail editors). */
export function ListEditor({ items, onChange, placeholder }: { items: string[]; onChange: (v: string[]) => void; placeholder?: string }) {
  return (
    <div className="list-editor">
      {items.map((it, i) => (
        <div key={i} className="row">
          <textarea rows={2} value={it} onChange={(e) => onChange(items.map((x, j) => (j === i ? e.target.value : x)))} />
          <button className="icon" title="Remove" onClick={() => onChange(items.filter((_, j) => j !== i))}>
            ✕
          </button>
        </div>
      ))}
      <button className="link" onClick={() => onChange([...items, ""])}>
        + add {placeholder ?? "item"}
      </button>
    </div>
  );
}

export function svgUrl(svg: string) {
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

export function ImageCard({
  image,
  aspect,
  onRegenerate,
  caption,
}: {
  image: GeneratedImage;
  aspect: "portrait" | "landscape";
  onRegenerate?: () => void;
  caption?: ReactNode;
}) {
  return (
    <figure className={`image-card ${aspect}`}>
      <div className="frame">
        {image.status === "done" && image.svg ? (
          <img src={svgUrl(image.svg)} alt={image.name} />
        ) : image.status === "pending" ? (
          <div className="ph">
            <span className="spinner" /> drawing…
          </div>
        ) : (
          <div className="ph err">⚠ {image.error ?? "failed"}</div>
        )}
      </div>
      <figcaption>
        <b>{image.name}</b>
        {onRegenerate && image.status !== "pending" && (
          <button className="link" onClick={onRegenerate} title="Generate this image again">
            ↻ regenerate
          </button>
        )}
        {caption}
      </figcaption>
    </figure>
  );
}
