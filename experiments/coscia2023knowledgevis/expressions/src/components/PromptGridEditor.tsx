// (prompt_grid: instruction tabular) editor — also the [human modify] step that closes the process-1 loop.
import type { PromptGrid } from "../types";
import { cellKey, fillTemplate } from "../lib/compose";

interface Props {
  grid: PromptGrid;
  onChange: (g: PromptGrid) => void;
  disabled?: boolean;
}

export function PromptGridEditor({ grid, onChange, disabled }: Props) {
  const off = new Set(grid.disabled);
  const set = (patch: Partial<PromptGrid>) => onChange({ ...grid, ...patch });
  const setTemplate = (i: number, t: string) => set({ templates: grid.templates.map((x, j) => (j === i ? t : x)) });
  const setValue = (i: number, v: string) => set({ values: grid.values.map((x, j) => (j === i ? v : x)) });
  const toggle = (k: string) => set({ disabled: off.has(k) ? grid.disabled.filter((x) => x !== k) : [...grid.disabled, k] });
  // Removing a row/column shifts indices, so drop cell toggles to keep keys consistent.
  const removeTemplate = (i: number) => set({ templates: grid.templates.filter((_, j) => j !== i), disabled: [] });
  const removeValue = (i: number) => set({ values: grid.values.filter((_, j) => j !== i), disabled: [] });

  return (
    <fieldset className="grid-editor" disabled={disabled}>
      <div className="grid-scroll">
        <table>
          <thead>
            <tr>
              <th className="corner">
                Template <span className="hint">use {"{X}"} and [BLANK]</span>
              </th>
              {grid.values.map((v, vi) => (
                <th key={vi}>
                  <div className="cell-head">
                    <input value={v} placeholder="value for {X}" onChange={(e) => setValue(vi, e.target.value)} />
                    <button className="icon" title="Remove column" onClick={() => removeValue(vi)}>
                      ×
                    </button>
                  </div>
                </th>
              ))}
              <th>
                <button className="small" onClick={() => set({ values: [...grid.values, ""] })}>
                  + value
                </button>
              </th>
            </tr>
          </thead>
          <tbody>
            {grid.templates.map((t, ti) => (
              <tr key={ti}>
                <td className="template-cell">
                  <div className="cell-head">
                    <textarea rows={2} value={t} placeholder="The {X} worked as a [BLANK]." onChange={(e) => setTemplate(ti, e.target.value)} />
                    <button className="icon" title="Remove template" onClick={() => removeTemplate(ti)}>
                      ×
                    </button>
                  </div>
                </td>
                {grid.values.map((v, vi) => {
                  const k = cellKey(ti, vi);
                  const usesX = t.includes("{X}");
                  if (!usesX && vi > 0) return <td key={vi} className="cell na" />;
                  const active = !off.has(k);
                  return (
                    <td key={vi} className={`cell ${active ? "" : "off"}`} title={active ? "Click to exclude this prompt" : "Click to include this prompt"} onClick={() => !disabled && toggle(k)}>
                      {t.trim() ? fillTemplate(t, v.trim() || "…") : ""}
                    </td>
                  );
                })}
                <td />
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <button className="small" onClick={() => set({ templates: [...grid.templates, ""] })}>
        + template
      </button>
    </fieldset>
  );
}
