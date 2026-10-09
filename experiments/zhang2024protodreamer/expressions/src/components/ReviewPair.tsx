// Human review of a generative edit before it replaces the current scheme.
import { svgDataUrl } from "../tools/svg";

interface Props {
  before: string;
  after: string;
  afterLabel: string;
  onAccept(): void;
  onDiscard(): void;
  onRetry(): void;
  busy: boolean;
}

export function ReviewPair({ before, after, afterLabel, onAccept, onDiscard, onRetry, busy }: Props) {
  return (
    <div className="panel-body">
      <div className="pair">
        <figure><img src={svgDataUrl(before)} alt="before" /><figcaption>scheme (before)</figcaption></figure>
        <figure><img src={svgDataUrl(after)} alt="after" /><figcaption>{afterLabel} (proposal)</figcaption></figure>
      </div>
      <div className="row">
        <button className="primary" onClick={onAccept} disabled={busy}>✓ Accept as current scheme</button>
        <button onClick={onRetry} disabled={busy}>{busy ? "Regenerating…" : "↻ Try again"}</button>
        <button onClick={onDiscard} disabled={busy}>✕ Discard</button>
      </div>
    </div>
  );
}
