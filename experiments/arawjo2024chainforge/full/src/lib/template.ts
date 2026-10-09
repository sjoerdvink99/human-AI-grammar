// Template variables: {name} is filled from a connected input, {#name} from metadata.
const VAR_RE = /\{(#?)([^{}\n]+)\}/g;

export function templateVars(template: string): string[] {
  const out: string[] = [];
  for (const m of template.matchAll(VAR_RE)) {
    const name = m[2].trim();
    if (!m[1] && name && !out.includes(name)) out.push(name);
  }
  return out;
}

export function fillTemplate(template: string, vars: Record<string, string>, meta: Record<string, string> = {}): string {
  return template.replace(VAR_RE, (whole, hash: string, raw: string) => {
    const name = raw.trim();
    const v = hash ? meta[name] ?? vars[name] : vars[name];
    return v === undefined ? whole : v;
  });
}
