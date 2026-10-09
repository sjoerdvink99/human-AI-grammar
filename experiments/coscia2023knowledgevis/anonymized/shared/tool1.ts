// tool_1 — the deterministic analysis tool. It performs every [tool_1 …] step in the design:
// compose (prompts, export), translate (chart data), modify (term exclusion), select (filter), match (search).
import type {
  Agreement,
  Assessment,
  Codebook,
  Dataset,
  ExportKind,
  Filter,
  Prediction,
  RowPrompt,
  Table,
} from "./types";

export function rowId(index: number): string {
  return `row-${index + 1}`;
}

// ---------------------------------------------------------------- process 1: [tool_1 compose] r1 + r3 -> r4*

export function composePrompt(text: string, codebook: Codebook): string {
  const labelLines = codebook.labels.map((l) => `- ${l.name}: ${l.definition || "(no definition)"}`).join("\n");
  return [
    `Task: ${codebook.task || "Assign exactly one label to the text."}`,
    "",
    "Labels (choose exactly one, spelled exactly as written):",
    labelLines,
    "",
    "Text:",
    '"""',
    text,
    '"""',
    "",
    "Return the label, your confidence between 0 and 1, and a one-sentence rationale.",
  ].join("\n");
}

export function composePrompts(dataset: Dataset, codebook: Codebook): RowPrompt[] {
  return dataset.rows.map((row, i) => ({
    id: rowId(i),
    prompt: composePrompt(row[codebook.textColumn] ?? "", codebook),
  }));
}

// ---------------------------------------------------------------- process 1: [tool_1 translate] r5 + r6 -> r7, r8, r9

const STOPWORDS = new Set(
  (
    "a an and are as at be been but by for from had has have he her his i if in into is it its just me my no not of on or our " +
    "so than that the their them then there these they this to too us was we were what when which who will with would you your " +
    "very can could do does did get got all any also am more most much one only out over really some such up about after again " +
    "because before being both each few here how off once other own same she should through under until while why"
  ).split(" "),
);

export function tokenize(text: string): string[] {
  return (text.toLowerCase().match(/[a-z][a-z'’]+/g) ?? [])
    .map((t) => t.replace(/['’]s$/, ""))
    .filter((t) => t.length > 2 && !STOPWORDS.has(t));
}

/** r7 data: count per label, split by agreement. */
export interface DistributionBar {
  label: string;
  total: number;
  byAgreement: Record<Agreement, number>;
}
export function labelDistribution(
  predictions: Prediction[],
  assessments: Assessment[],
  labelOrder: string[],
): DistributionBar[] {
  const agreementOf = new Map(assessments.map((a) => [a.id, a.agreement]));
  const labels = [...labelOrder];
  for (const p of predictions) if (!labels.includes(p.label)) labels.push(p.label);
  const bars = labels.map<DistributionBar>((label) => ({
    label,
    total: 0,
    byAgreement: { agree: 0, disagree: 0, "no reference": 0, failed: 0 },
  }));
  for (const p of predictions) {
    const bar = bars.find((b) => b.label === p.label)!;
    bar.total++;
    bar.byAgreement[agreementOf.get(p.id) ?? "no reference"]++;
  }
  return bars;
}

/** r8 data (and process 2's [tool_1 modify]): top terms for one label, excluding selected terms r11. */
export interface TermCount {
  term: string;
  count: number;
}
export function termFrequencies(
  predictions: Prediction[],
  label: string,
  excluded: string[],
  limit = 15,
): TermCount[] {
  const skip = new Set(excluded.map((t) => t.toLowerCase()));
  const counts = new Map<string, number>();
  for (const p of predictions) {
    if (label && p.label !== label) continue;
    for (const t of new Set(tokenize(p.text))) {
      if (skip.has(t)) continue;
      counts.set(t, (counts.get(t) ?? 0) + 1);
    }
  }
  return [...counts.entries()]
    .map(([term, count]) => ({ term, count }))
    .sort((a, b) => b.count - a.count || a.term.localeCompare(b.term))
    .slice(0, limit);
}

/** r9 data: 2D positions of each row from TF-IDF vectors projected with PCA (deterministic). */
export interface Point {
  id: string;
  x: number;
  y: number;
}
export function projectTexts(items: { id: string; text: string }[]): Point[] {
  const n = items.length;
  if (n === 0) return [];
  const docs = items.map((it) => tokenize(it.text));
  const vocab = new Map<string, number>();
  const df = new Map<string, number>();
  for (const d of docs) for (const t of new Set(d)) df.set(t, (df.get(t) ?? 0) + 1);
  for (const t of [...df.keys()].sort()) vocab.set(t, vocab.size);
  const dim = vocab.size;
  if (dim === 0) return items.map((it, i) => ({ id: it.id, x: i, y: 0 }));
  // TF-IDF, L2-normalised
  const X = docs.map((d) => {
    const v = new Float64Array(dim);
    for (const t of d) v[vocab.get(t)!] += 1;
    for (const [t, j] of vocab) if (v[j]) v[j] *= Math.log((1 + n) / (1 + df.get(t)!)) + 1;
    const norm = Math.hypot(...v) || 1;
    for (let j = 0; j < dim; j++) v[j] /= norm;
    return v;
  });
  // centre
  const mean = new Float64Array(dim);
  for (const v of X) for (let j = 0; j < dim; j++) mean[j] += v[j] / n;
  for (const v of X) for (let j = 0; j < dim; j++) v[j] -= mean[j];
  // power iteration on X^T X for the two leading components, with deflation
  const components: Float64Array[] = [];
  for (let c = 0; c < 2; c++) {
    let w = new Float64Array(dim).map((_, j) => Math.sin(j * 12.9898 + c * 78.233 + 1));
    for (let iter = 0; iter < 100; iter++) {
      const next = new Float64Array(dim);
      for (const v of X) {
        let s = 0;
        for (let j = 0; j < dim; j++) s += v[j] * w[j];
        for (let j = 0; j < dim; j++) next[j] += s * v[j];
      }
      for (const prev of components) {
        let s = 0;
        for (let j = 0; j < dim; j++) s += next[j] * prev[j];
        for (let j = 0; j < dim; j++) next[j] -= s * prev[j];
      }
      const norm = Math.hypot(...next) || 1;
      w = next.map((x) => x / norm);
    }
    components.push(w);
  }
  return X.map((v, i) => {
    const [a, b] = components.map((w) => v.reduce((s, x, j) => s + x * w[j], 0));
    return { id: items[i].id, x: a, y: b };
  });
}

// ---------------------------------------------------------------- process 4: [tool_1 select] r5 + r6 + r13 -> r14

export function filterRows(predictions: Prediction[], assessments: Assessment[], filter: Filter): Prediction[] {
  const agreementOf = new Map(assessments.map((a) => [a.id, a.agreement]));
  return predictions.filter(
    (p) =>
      (filter.labels.length === 0 || filter.labels.includes(p.label)) &&
      p.confidence >= filter.minConfidence &&
      p.confidence <= filter.maxConfidence &&
      (filter.agreements.length === 0 || filter.agreements.includes(agreementOf.get(p.id) ?? "no reference")),
  );
}

// ---------------------------------------------------------------- process 5: [tool_1 match] r5 + r15 -> r16

/** Case-insensitive match of every whitespace-separated query term in text, label or rationale. */
export function matchRows(predictions: Prediction[], query: string): Set<string> {
  const terms = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (terms.length === 0) return new Set();
  return new Set(
    predictions
      .filter((p) => {
        const hay = `${p.text}\n${p.label}\n${p.rationale}`.toLowerCase();
        return terms.every((t) => hay.includes(t));
      })
      .map((p) => p.id),
  );
}

// ---------------------------------------------------------------- process 6: [tool_1 compose] r5 + r6 + r17 -> r18

export function composeExport(predictions: Prediction[], assessments: Assessment[], kind: ExportKind): Table {
  const assessmentOf = new Map(assessments.map((a) => [a.id, a]));
  if (kind === "summary") {
    const labels = [...new Set(predictions.map((p) => p.label))].sort();
    const rows = labels.map((label) => {
      const ps = predictions.filter((p) => p.label === label);
      const withGold = ps.filter((p) => assessmentOf.get(p.id)?.agreement === "agree" || assessmentOf.get(p.id)?.agreement === "disagree");
      const agree = ps.filter((p) => assessmentOf.get(p.id)?.agreement === "agree").length;
      const meanConf = ps.reduce((s, p) => s + p.confidence, 0) / (ps.length || 1);
      return {
        label,
        count: String(ps.length),
        share: (ps.length / (predictions.length || 1)).toFixed(3),
        mean_confidence: meanConf.toFixed(3),
        low_confidence: String(ps.filter((p) => assessmentOf.get(p.id)?.confidenceBand === "low").length),
        precision_vs_reference: withGold.length ? (agree / withGold.length).toFixed(3) : "",
      };
    });
    return {
      columns: ["label", "count", "share", "mean_confidence", "low_confidence", "precision_vs_reference"],
      rows,
    };
  }
  const source = kind === "disagreements"
    ? predictions.filter((p) => assessmentOf.get(p.id)?.agreement === "disagree")
    : predictions;
  return {
    columns: ["id", "text", "label", "confidence", "confidence_band", "reference", "agreement", "rationale"],
    rows: source.map((p) => ({
      id: p.id,
      text: p.text,
      label: p.label,
      confidence: p.confidence.toFixed(2),
      confidence_band: assessmentOf.get(p.id)?.confidenceBand ?? "",
      reference: p.gold,
      agreement: assessmentOf.get(p.id)?.agreement ?? "",
      rationale: p.rationale,
    })),
  };
}

export function toCSV(table: Table): string {
  const esc = (v: string) => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
  return [table.columns.map(esc).join(","), ...table.rows.map((r) => table.columns.map((c) => esc(r[c] ?? "")).join(","))].join("\n");
}
