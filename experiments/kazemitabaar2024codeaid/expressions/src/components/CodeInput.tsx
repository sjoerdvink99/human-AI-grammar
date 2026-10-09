// Editable code field (formal medium input) with Tab inserting spaces.
export function CodeInput({ value, onChange, rows = 12, placeholder }: { value: string; onChange: (v: string) => void; rows?: number; placeholder?: string }) {
  return (
    <textarea
      className="code-input"
      spellCheck={false}
      rows={rows}
      value={value}
      placeholder={placeholder}
      onChange={(e) => onChange(e.target.value)}
      onKeyDown={(e) => {
        if (e.key !== 'Tab') return;
        e.preventDefault();
        const t = e.currentTarget;
        const { selectionStart: s, selectionEnd: end } = t;
        const next = value.slice(0, s) + '    ' + value.slice(end);
        onChange(next);
        requestAnimationFrame(() => { t.selectionStart = t.selectionEnd = s + 4; });
      }}
    />
  );
}
