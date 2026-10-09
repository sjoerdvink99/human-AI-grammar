/**
 * Process 4 — r19 is a list of logic facts, one per line:
 *   predicate(subject, object).      e.g. converts(photosynthesis, light_energy).
 *   predicate(subject).              e.g. renewable(solar_power).
 * Lines starting with % are comments. Tool translate turns them into sentences (r20).
 */
export interface Fact { predicate: string; args: string[] }

const FACT = /^([a-z][a-zA-Z0-9_]*)\s*\(\s*(.+?)\s*\)\s*\.?$/;

function splitArgs(s: string): string[] {
  const out: string[] = [];
  let cur = "";
  let quote: string | null = null;
  for (const ch of s) {
    if (quote) { if (ch === quote) quote = null; else cur += ch; continue; }
    if (ch === '"' || ch === "'") { quote = ch; continue; }
    if (ch === ",") { out.push(cur.trim()); cur = ""; continue; }
    cur += ch;
  }
  out.push(cur.trim());
  return out.filter(Boolean);
}

export function parseFacts(code: string): { facts: Fact[]; errors: string[] } {
  const facts: Fact[] = [];
  const errors: string[] = [];
  code.split("\n").forEach((raw, i) => {
    const line = raw.trim();
    if (!line || line.startsWith("%")) return;
    const m = FACT.exec(line);
    if (!m) { errors.push(`line ${i + 1}: cannot parse "${line}"`); return; }
    const args = splitArgs(m[2]);
    if (args.length < 1 || args.length > 3) { errors.push(`line ${i + 1}: expected 1–3 arguments`); return; }
    facts.push({ predicate: m[1], args });
  });
  return { facts, errors };
}

const words = (s: string) => s.replace(/_/g, " ").trim();

export function factToSentence(f: Fact): string {
  const pred = words(f.predicate);
  const [a, b, c] = f.args.map(words);
  let s: string;
  if (f.args.length === 1) s = `${a} is ${pred}`;
  else if (f.predicate === "is_a") s = `${a} is ${/^[aeiou]/i.test(b) ? "an" : "a"} ${b}`;
  else if (f.args.length === 2) s = `${a} ${pred} ${b}`;
  else s = `${a} ${pred} ${b} (${c})`;
  return s.charAt(0).toUpperCase() + s.slice(1) + ".";
}

/** Tool translate: r19 (formal) -> r20 (language). */
export function translateFacts(code: string): { text: string; errors: string[]; facts: Fact[] } {
  const { facts, errors } = parseFacts(code);
  return { text: facts.map(factToSentence).join(" "), errors, facts };
}
