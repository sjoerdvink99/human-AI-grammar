import { useState } from "react";

const norm = (s: string) => s.trim().toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");

/** Categorical label input: one button per existing label plus a field to create a new one. */
export function LabelPicker({
  options,
  value,
  onChange,
  suggested,
  disabled,
}: {
  options: string[];
  value: string;
  onChange: (v: string) => void;
  suggested?: string;
  disabled?: boolean;
}) {
  const [draft, setDraft] = useState("");
  const all = value && !options.includes(value) ? [...options, value] : options;
  return (
    <div className="label-picker">
      {all.map((o) => (
        <button
          key={o}
          disabled={disabled}
          className={`chip ${value === o ? "on" : ""} ${suggested === o ? "suggested" : ""}`}
          onClick={() => onChange(value === o ? "" : o)}
          title={suggested === o ? "model's suggestion" : undefined}
        >
          {o}
        </button>
      ))}
      <input
        disabled={disabled}
        className="new-label"
        placeholder="+ new label"
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && norm(draft)) {
            onChange(norm(draft));
            setDraft("");
          }
        }}
        onBlur={() => {
          if (norm(draft)) {
            onChange(norm(draft));
            setDraft("");
          }
        }}
      />
    </div>
  );
}
