import { MASK, SUBJECT, type PromptGrid, type Prompt } from '../shared/types.js';

export class ValidationError extends Error {}

/** [tool_1 compose]: prompt_grid_1 -> prompts_1* (cross product of templates × subjects). */
export function composePrompts(grid: PromptGrid): Prompt[] {
  const templates = grid.templates.map((t) => t.trim()).filter(Boolean);
  const subjects = [...new Set(grid.subjects.map((s) => s.trim()).filter(Boolean))];
  if (templates.length === 0) throw new ValidationError('Add at least one template.');
  const prompts: Prompt[] = [];
  templates.forEach((template, templateIndex) => {
    const masks = template.split(MASK).length - 1;
    if (masks !== 1) throw new ValidationError(`Template "${template}" must contain exactly one ${MASK}.`);
    const hasSubject = template.includes(SUBJECT);
    if (hasSubject && subjects.length === 0) throw new ValidationError(`Template "${template}" uses ${SUBJECT} but no subjects are given.`);
    const subs = hasSubject ? subjects : [''];
    for (const subject of subs) {
      prompts.push({
        id: `p${prompts.length}`,
        template,
        templateIndex,
        subject,
        text: hasSubject ? template.split(SUBJECT).join(subject) : template,
      });
    }
  });
  if (prompts.length > 40) throw new ValidationError(`Too many prompt variations (${prompts.length}); the maximum is 40.`);
  return prompts;
}
