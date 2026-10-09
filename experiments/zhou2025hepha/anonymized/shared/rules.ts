// r10 (artifact formal): a tiny rule DSL, its parser, its interpreter ([tool assign]),
// and a deterministic rule learner ([tool generate]).
//
// Grammar (one rule per line, first matching rule wins; '#' starts a comment):
//   IF <cond> (AND <cond>)* THEN "<label>"
//   <cond> ::= <attr> <op> <value>      op ::= = | != | > | < | >= | <=
//   <value> ::= "string" | number | true | false
import type { AttributeDef, AttributeRecord, AttrValue, Condition, Op, Rule } from "./types.ts";

export const ABSTAIN = "?";

export interface ParseError {
  line: number;
  message: string;
}

const COND_RE = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*(!=|>=|<=|=|>|<)\s*("(?:[^"\\]|\\.)*"|-?\d+(?:\.\d+)?|true|false)\s*$/;

function parseValue(raw: string): string | number | boolean {
  if (raw === "true") return true;
  if (raw === "false") return false;
  if (raw.startsWith('"')) return JSON.parse(raw) as string;
  return Number(raw);
}

function stripComment(line: string): string {
  let inStr = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === "\\" && inStr) i++;
    else if (ch === '"') inStr = !inStr;
    else if (ch === "#" && !inStr) return line.slice(0, i);
  }
  return line;
}

export function parseRules(
  source: string,
  schema?: AttributeDef[],
  vocabulary?: string[],
): { rules: Rule[]; errors: ParseError[] } {
  const rules: Rule[] = [];
  const errors: ParseError[] = [];
  const byName = new Map((schema ?? []).map((a) => [a.name, a]));
  source.split("\n").forEach((rawLine, i) => {
    const line = i + 1;
    const text = stripComment(rawLine).trim();
    if (!text) return;
    const m = /^IF\s+(.+?)\s+THEN\s+("(?:[^"\\]|\\.)*")\s*$/i.exec(text);
    if (!m) {
      errors.push({ line, message: 'expected: IF <attr> <op> <value> [AND ...] THEN "<label>"' });
      return;
    }
    const label = JSON.parse(m[2]) as string;
    if (vocabulary && vocabulary.length && !vocabulary.includes(label)) {
      errors.push({ line, message: `unknown label "${label}" (labels: ${vocabulary.join(", ")})` });
    }
    const conditions: Condition[] = [];
    for (const part of m[1].split(/\s+AND\s+/i)) {
      const c = COND_RE.exec(part);
      if (!c) {
        errors.push({ line, message: `cannot parse condition "${part.trim()}"` });
        continue;
      }
      const cond: Condition = { attr: c[1], op: c[2] as Op, value: parseValue(c[3]) };
      const def = byName.get(cond.attr);
      if (schema && !def) errors.push({ line, message: `unknown attribute "${cond.attr}"` });
      if (def) {
        if (def.type === "number" && typeof cond.value !== "number")
          errors.push({ line, message: `"${cond.attr}" is numeric` });
        if (def.type === "boolean" && typeof cond.value !== "boolean")
          errors.push({ line, message: `"${cond.attr}" is true/false` });
        if (def.type !== "number" && !["=", "!="].includes(cond.op))
          errors.push({ line, message: `"${cond.attr}" only supports = and !=` });
        if (def.type === "categorical" && def.values && typeof cond.value === "string" && !def.values.includes(cond.value))
          errors.push({ line, message: `"${cond.value}" is not a value of "${cond.attr}" (${def.values.join(", ")})` });
      }
      conditions.push(cond);
    }
    rules.push({ conditions, label, line });
  });
  return { rules, errors };
}

function fmtValue(v: string | number | boolean): string {
  return typeof v === "string" ? JSON.stringify(v) : String(v);
}

export function conditionText(c: Condition): string {
  return `${c.attr} ${c.op} ${fmtValue(c.value)}`;
}

export function ruleText(r: Pick<Rule, "conditions" | "label">): string {
  return `IF ${r.conditions.map(conditionText).join(" AND ")} THEN ${JSON.stringify(r.label)}`;
}

export function matches(c: Condition, v: AttrValue | undefined): boolean {
  if (v === null || v === undefined) return false;
  switch (c.op) {
    case "=":
      return v === c.value;
    case "!=":
      return v !== c.value;
    case ">":
      return typeof v === "number" && v > (c.value as number);
    case "<":
      return typeof v === "number" && v < (c.value as number);
    case ">=":
      return typeof v === "number" && v >= (c.value as number);
    case "<=":
      return typeof v === "number" && v <= (c.value as number);
  }
}

export function ruleMatches(rule: Pick<Rule, "conditions">, rec: AttributeRecord): boolean {
  return rule.conditions.every((c) => matches(c, rec.values[c.attr]));
}

/** [tool assign]: apply the decision list to every attribute record → r11. */
export function applyRules(rules: Pick<Rule, "conditions" | "label">[], records: AttributeRecord[]) {
  const ruleLabels: Record<string, string> = {};
  const firedBy: Record<string, number[]> = {};
  for (const rec of records) {
    const fired: number[] = [];
    rules.forEach((r, i) => {
      if (ruleMatches(r, rec)) fired.push(i);
    });
    firedBy[rec.imageId] = fired;
    ruleLabels[rec.imageId] = fired.length ? rules[fired[0]].label : ABSTAIN;
  }
  return { ruleLabels, firedBy };
}

// ---------------------------------------------------------------------------
// [tool generate]: sequential-covering decision-list learner over r6 + r9.

function candidateConditions(schema: AttributeDef[], records: AttributeRecord[]): Condition[] {
  const out: Condition[] = [];
  for (const a of schema) {
    if (a.type === "boolean") {
      out.push({ attr: a.name, op: "=", value: true }, { attr: a.name, op: "=", value: false });
    } else if (a.type === "categorical") {
      const seen = new Set<string>();
      for (const r of records) {
        const v = r.values[a.name];
        if (typeof v === "string") seen.add(v);
      }
      for (const v of seen) out.push({ attr: a.name, op: "=", value: v });
    } else {
      const nums = [...new Set(records.map((r) => r.values[a.name]).filter((v): v is number => typeof v === "number"))].sort(
        (x, y) => x - y,
      );
      for (let i = 0; i + 1 < nums.length; i++) {
        const t = Math.round(((nums[i] + nums[i + 1]) / 2) * 100) / 100;
        out.push({ attr: a.name, op: "<", value: t }, { attr: a.name, op: ">", value: t });
      }
    }
  }
  return out;
}

interface Example {
  rec: AttributeRecord;
  label: string;
}

function laplace(pos: number, n: number, k: number) {
  return (pos + 1) / (n + k);
}

export interface LearnOptions {
  maxConditions?: number;
  maxRules?: number;
  minPrecision?: number;
}

export function synthesize(
  schema: AttributeDef[],
  records: AttributeRecord[],
  humanLabels: Record<string, string>,
  vocabulary: string[],
  opts: LearnOptions = {},
): string {
  const maxConditions = opts.maxConditions ?? 3;
  const maxRules = opts.maxRules ?? 12;
  const minPrecision = opts.minPrecision ?? 0.6;
  const byId = new Map(records.map((r) => [r.imageId, r]));
  let remaining: Example[] = Object.entries(humanLabels)
    .filter(([id]) => byId.has(id))
    .map(([id, label]) => ({ rec: byId.get(id)!, label }));
  if (remaining.length === 0) return "# No labelled images yet: select images and assign a label.\n";
  const cands = candidateConditions(schema, records);
  const k = Math.max(2, vocabulary.length);
  const rules: { conditions: Condition[]; label: string; pos: number; n: number }[] = [];

  while (remaining.length && rules.length < maxRules) {
    let best: { conditions: Condition[]; label: string; pos: number; n: number; score: number } | null = null;
    for (const label of new Set(remaining.map((e) => e.label))) {
      // greedy grow one rule for this label
      let conds: Condition[] = [];
      let covered = remaining;
      let pos = covered.filter((e) => e.label === label).length;
      let score = -Infinity; // a rule needs at least one condition
      for (let depth = 0; depth < maxConditions; depth++) {
        let step: { c: Condition; cov: Example[]; pos: number; score: number } | null = null;
        for (const c of cands) {
          if (conds.some((x) => x.attr === c.attr)) continue;
          const cov = covered.filter((e) => matches(c, e.rec.values[c.attr]));
          const p = cov.filter((e) => e.label === label).length;
          if (p === 0) continue;
          const s = laplace(p, cov.length, k);
          if (!step || s > step.score || (s === step.score && p > step.pos)) step = { c, cov, pos: p, score: s };
        }
        if (!step || step.score <= score) break;
        conds = [...conds, step.c];
        covered = step.cov;
        pos = step.pos;
        score = step.score;
        if (pos === covered.length) break;
      }
      if (conds.length === 0) continue;
      if (!best || score > best.score || (score === best.score && pos > best.pos))
        best = { conditions: conds, label, pos, n: covered.length, score };
    }
    if (!best || best.pos / best.n < minPrecision) break;
    rules.push(best);
    const chosen = best;
    remaining = remaining.filter((e) => !ruleMatches(chosen, e.rec));
  }

  const lines = [
    `# Learned from ${Object.keys(humanLabels).length} human-labelled images. First matching rule wins; unmatched images get "${ABSTAIN}".`,
    ...rules.map((r) => `${ruleText(r)}    # ${r.pos}/${r.n} labelled examples`),
  ];
  if (remaining.length) lines.push(`# ${remaining.length} labelled image(s) not explained by any rule.`);
  return lines.join("\n") + "\n";
}
