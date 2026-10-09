// r9 (artifact formal): the classifier, written in a tiny weighted-term DSL.
//
//   # comment
//   label billing
//     bias 0.1
//     +2.0 "refund"
//     -1.5 "password"
//   label login
//     +2.5 "reset password"
//
// Execution: score(label) = bias + Σ weight for every term that occurs in the text
// (case-insensitive, word-boundary phrase match). Probabilities = softmax(scores).

export interface TermWeight {
  term: string;
  weight: number;
}
export interface LabelBlock {
  label: string;
  bias: number;
  terms: TermWeight[];
}
export interface Classifier {
  labels: LabelBlock[];
}

export class DslError extends Error {
  constructor(msg: string, public line: number) {
    super(`line ${line}: ${msg}`);
  }
}

export function normalizeLabel(label: string): string {
  return label.trim().toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");
}
export function normalizeTerm(term: string): string {
  return term.trim().toLowerCase().replace(/\s+/g, " ");
}

export function parseDsl(source: string): Classifier {
  const labels: LabelBlock[] = [];
  let current: LabelBlock | null = null;
  source.split(/\r?\n/).forEach((raw, i) => {
    const line = raw.replace(/#.*$/, "").trim();
    const n = i + 1;
    if (!line) return;
    let m: RegExpMatchArray | null;
    if ((m = line.match(/^label\s+([A-Za-z0-9_\-]+)$/))) {
      const name = normalizeLabel(m[1]);
      if (labels.some((l) => l.label === name)) throw new DslError(`duplicate label "${name}"`, n);
      current = { label: name, bias: 0, terms: [] };
      labels.push(current);
    } else if ((m = line.match(/^bias\s+([+-]?\d+(?:\.\d+)?)$/))) {
      if (!current) throw new DslError("bias outside of a label block", n);
      current.bias = Number(m[1]);
    } else if ((m = line.match(/^([+-]\d+(?:\.\d+)?)\s+"([^"]+)"$/))) {
      if (!current) throw new DslError("term outside of a label block", n);
      const term = normalizeTerm(m[2]);
      if (!current.terms.some((t) => t.term === term)) current.terms.push({ term, weight: Number(m[1]) });
    } else {
      throw new DslError(`cannot parse "${line}"`, n);
    }
  });
  if (labels.length === 0) throw new DslError("no label blocks", 1);
  return { labels };
}

export function printDsl(c: Classifier, header?: string): string {
  const out: string[] = [];
  if (header) out.push(`# ${header}`);
  for (const b of c.labels) {
    out.push(`label ${b.label}`);
    out.push(`  bias ${fmt(b.bias)}`);
    for (const t of [...b.terms].sort((a, b) => b.weight - a.weight)) out.push(`  ${fmt(t.weight, true)} "${t.term}"`);
  }
  return out.join("\n");
}

function fmt(n: number, signed = false): string {
  const s = (Math.round(n * 100) / 100).toFixed(2);
  return signed && n >= 0 ? `+${s}` : s;
}

function escapeRe(s: string) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function termOccurs(text: string, term: string): boolean {
  return new RegExp(`(^|[^a-z0-9])${escapeRe(term)}($|[^a-z0-9])`, "i").test(text);
}

export interface Contribution {
  label: string;
  term: string;
  weight: number;
}

export interface Execution {
  scores: Record<string, number>;
  probabilities: Record<string, number>;
  top: string;
  margin: number; // p(top1) - p(top2)
  contributions: Contribution[];
}

export function executeClassifier(c: Classifier, text: string): Execution {
  const scores: Record<string, number> = {};
  const contributions: Contribution[] = [];
  for (const b of c.labels) {
    let s = b.bias;
    for (const t of b.terms) {
      if (termOccurs(text, t.term)) {
        s += t.weight;
        contributions.push({ label: b.label, term: t.term, weight: t.weight });
      }
    }
    scores[b.label] = s;
  }
  const max = Math.max(...Object.values(scores));
  const exps = Object.fromEntries(Object.entries(scores).map(([k, v]) => [k, Math.exp(v - max)]));
  const z = Object.values(exps).reduce((a, b) => a + b, 0);
  const probabilities = Object.fromEntries(Object.entries(exps).map(([k, v]) => [k, v / z]));
  const sorted = Object.entries(probabilities).sort((a, b) => b[1] - a[1]);
  return {
    scores,
    probabilities,
    top: sorted[0][0],
    margin: sorted.length > 1 ? sorted[0][1] - sorted[1][1] : 1,
    contributions,
  };
}
