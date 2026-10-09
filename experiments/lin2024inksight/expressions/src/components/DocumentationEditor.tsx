interface Props {
  /** documentation_1 */
  generated: string;
  /** documentation_n (current) */
  text: string;
  validated: boolean;
  warning?: string;
  onChange: (t: string) => void;
  onRevert: () => void;
  onRegenerate: () => void;
}

/** Process 3 — [human modify]: documentation_1 → documentation_2 (direct editing) */
export function DocumentationEditor({ generated, text, validated, warning, onChange, onRevert, onRegenerate }: Props) {
  const edited = text !== generated;
  return (
    <div className="doc-editor">
      <div className="row">
        <h3>Documentation</h3>
        <span className={`badge ${validated ? 'ok' : 'warn-badge'}`} title={validated ? 'Every number appears in the computed facts' : 'Model output could not be verified'}>
          {validated ? 'numbers verified' : 'drafts only'}
        </span>
        {edited && <span className="badge edited">edited</span>}
      </div>
      {warning && <p className="warn small">{warning}</p>}
      <textarea value={text} onChange={(e) => onChange(e.target.value)} rows={6} aria-label="Documentation text" />
      <div className="row">
        <button onClick={onRegenerate} title="Ask the model again from the same drafts">
          ↻ Regenerate
        </button>
        <button onClick={onRevert} disabled={!edited}>
          Revert to generated
        </button>
        <span className="muted small">Saved to the card automatically.</span>
      </div>
    </div>
  );
}
