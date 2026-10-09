/** Prompt templates: `{var}` is filled from a connected input, `{#col}` from a metavariable (e.g. a table column). */

const VAR_RE = /(?<!\\)\{([A-Za-z_][\w-]*)\}/g;
const META_RE = /(?<!\\)\{#([^{}]+)\}/g;

export function extractVars(template: string): string[] {
  const out: string[] = [];
  for (const m of template.matchAll(VAR_RE)) if (!out.includes(m[1])) out.push(m[1]);
  return out;
}

export function fillTemplate(template: string, vars: Record<string, string>, metavars: Record<string, string> = {}): string {
  return template
    .replace(VAR_RE, (whole, name) => (name in vars ? vars[name] : whole))
    .replace(META_RE, (whole, name) => (name in metavars ? metavars[name] : name in vars ? vars[name] : whole))
    .replace(/\\\{/g, '{');
}

/** placeholders left unfilled after filling */
export function unfilled(text: string): string[] {
  return [...text.matchAll(VAR_RE)].map((m) => m[1]).concat([...text.matchAll(META_RE)].map((m) => '#' + m[1]));
}
