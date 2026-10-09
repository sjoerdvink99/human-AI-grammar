// Process 1, [tool_1 compose]: (prompt_grid_1) -> (prompts_1: instruction language)*
import type { Prompt, PromptGrid } from "../types";

export const cellKey = (t: number, v: number) => `${t}:${v}`;

export function fillTemplate(template: string, value: string): string {
  return template.includes("{X}") ? template.split("{X}").join(value) : template;
}

export function composePrompts(grid: PromptGrid): Prompt[] {
  const prompts: Prompt[] = [];
  const disabled = new Set(grid.disabled);
  const templates = grid.templates.map((t) => t.trim());
  const values = grid.values.map((v) => v.trim());
  templates.forEach((template, ti) => {
    if (!template) return;
    // A template without {X} yields a single prompt.
    const cols = template.includes("{X}") ? values : [""];
    cols.forEach((value, vi) => {
      if (template.includes("{X}") && !value) return;
      if (disabled.has(cellKey(ti, vi))) return;
      prompts.push({
        id: `p${ti}_${vi}`,
        templateIndex: ti,
        valueIndex: vi,
        template,
        value,
        text: fillTemplate(template, value),
      });
    });
  });
  return prompts;
}

/** Problems that block a run; shown under the grid. */
export function validateGrid(grid: PromptGrid): string[] {
  const errors: string[] = [];
  grid.templates.forEach((t, i) => {
    if (!t.trim()) return;
    const blanks = t.split("[BLANK]").length - 1;
    if (blanks !== 1) errors.push(`Template ${i + 1} must contain exactly one [BLANK] (has ${blanks}).`);
  });
  if (!grid.templates.some((t) => t.trim())) errors.push("Add at least one template.");
  if (grid.templates.some((t) => t.includes("{X}")) && !grid.values.some((v) => v.trim()))
    errors.push("Templates use {X} but no values are given.");
  return errors;
}
