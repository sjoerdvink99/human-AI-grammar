// rules (artifact formal): a decision list in a small DSL, one rule per line.
//
//   IF num_red >= 1 AND num_circles >= 1 THEN stop
//   IF dominant_shape = square THEN other
//   # IF num_green >= 2 THEN go        <- a disabled rule (comment)
//   ELSE other                          <- optional default rule
//
// The first rule whose conditions all hold assigns the label; otherwise the image is
// left unlabeled ("abstain"). Operators: = != >= <= > <. Values: numbers, true/false,
// or a category word (quotes allowed).

const OPS = ['>=', '<=', '!=', '=', '>', '<'];

/** @typedef {{pred: string, op: string, value: string|number|boolean}} Cond */
/** @typedef {{conds: Cond[], label: string, enabled: boolean, isDefault?: boolean, support?: number, line?: number}} Rule */

export function parseValue(raw) {
  const v = raw.trim().replace(/^["']|["']$/g, '');
  if (/^(true|false)$/i.test(v)) return v.toLowerCase() === 'true';
  if (/^-?\d+(\.\d+)?$/.test(v)) return Number(v);
  return v;
}

function parseCond(text, lineNo) {
  for (const op of OPS) {
    const i = text.indexOf(op);
    if (i > 0) {
      const pred = text.slice(0, i).trim();
      const value = text.slice(i + op.length).trim();
      if (!/^[a-z_][a-z0-9_]*$/i.test(pred)) throw new Error(`line ${lineNo}: bad predicate name "${pred}"`);
      if (!value) throw new Error(`line ${lineNo}: missing value after ${op}`);
      return { pred, op, value: parseValue(value) };
    }
  }
  // bare predicate name means "= true"
  if (/^[a-z_][a-z0-9_]*$/i.test(text.trim())) return { pred: text.trim(), op: '=', value: true };
  if (/^NOT\s+[a-z_][a-z0-9_]*$/i.test(text.trim())) return { pred: text.trim().slice(3).trim(), op: '=', value: false };
  throw new Error(`line ${lineNo}: cannot read condition "${text}"`);
}

/**
 * Parse DSL text into rules. Throws with a line number on syntax errors.
 * @param {string} text
 * @param {{classes?: string[], predicates?: string[]}} [schema] optional validation
 * @returns {Rule[]}
 */
export function parseRules(text, schema = {}) {
  /** @type {Rule[]} */
  const rules = [];
  text.split('\n').forEach((rawLine, idx) => {
    const lineNo = idx + 1;
    let line = rawLine.trim();
    if (!line) return;
    let enabled = true;
    if (line.startsWith('#')) {
      line = line.replace(/^#+\s*/, '');
      if (!/^(IF|ELSE)\b/i.test(line)) return; // plain comment
      enabled = false;
    }
    let rule;
    const els = line.match(/^ELSE\s+(\S+)\s*$/i);
    if (els) {
      rule = { conds: [], label: parseValue(els[1]).toString(), enabled, isDefault: true, line: lineNo };
    } else {
      const m = line.match(/^IF\s+(.+?)\s+THEN\s+(\S+)\s*$/i);
      if (!m) throw new Error(`line ${lineNo}: expected "IF <conditions> THEN <class>" or "ELSE <class>"`);
      const conds = m[1].split(/\s+AND\s+/i).map((c) => parseCond(c, lineNo));
      rule = { conds, label: String(parseValue(m[2])), enabled, line: lineNo };
    }
    if (schema.classes && !schema.classes.includes(rule.label))
      throw new Error(`line ${lineNo}: unknown class "${rule.label}" (classes: ${schema.classes.join(', ')})`);
    if (schema.predicates)
      for (const c of rule.conds)
        if (!schema.predicates.includes(c.pred)) throw new Error(`line ${lineNo}: unknown predicate "${c.pred}"`);
    rules.push(rule);
  });
  return rules;
}

const fmtVal = (v) => (typeof v === 'string' && /\s/.test(v) ? `"${v}"` : String(v));
export function formatCond(c) { return `${c.pred} ${c.op} ${fmtVal(c.value)}`; }
export function formatRule(r) {
  const body = r.isDefault ? `ELSE ${r.label}` : `IF ${r.conds.map(formatCond).join(' AND ')} THEN ${r.label}`;
  return (r.enabled ? '' : '# ') + body;
}
export function formatRules(rules) { return rules.map(formatRule).join('\n'); }

export function condHolds(c, features) {
  const x = features?.[c.pred];
  if (x === undefined || x === null) return false;
  const v = c.value;
  switch (c.op) {
    case '=': return typeof x === 'string' && typeof v === 'string' ? x.toLowerCase() === v.toLowerCase() : x === v;
    case '!=': return typeof x === 'string' && typeof v === 'string' ? x.toLowerCase() !== v.toLowerCase() : x !== v;
    case '>=': return Number(x) >= Number(v);
    case '<=': return Number(x) <= Number(v);
    case '>': return Number(x) > Number(v);
    case '<': return Number(x) < Number(v);
    default: return false;
  }
}

/** Index of the first enabled rule that fires, or -1. */
export function firstMatch(rules, features) {
  for (let i = 0; i < rules.length; i++) {
    const r = rules[i];
    if (r.enabled && r.conds.every((c) => condHolds(c, features))) return i;
  }
  return -1;
}

/**
 * [tool assign] rules -> auto_labels
 * @returns {Record<string, {label: string|null, rule: number}>}
 */
export function applyRules(rules, featuresById) {
  const out = {};
  for (const [id, f] of Object.entries(featuresById)) {
    const i = firstMatch(rules, f);
    out[id] = { label: i >= 0 ? rules[i].label : null, rule: i };
  }
  return out;
}

// ---------------------------------------------------------------------------
// [tool generate] manual_labels + visual_features -> rules
// A small CART tree (gini) over the typed predicates, flattened into a decision list.

function gini(labels) {
  if (!labels.length) return 0;
  const counts = {};
  for (const l of labels) counts[l] = (counts[l] || 0) + 1;
  return 1 - Object.values(counts).reduce((s, c) => s + (c / labels.length) ** 2, 0);
}
function majority(labels) {
  const counts = {};
  for (const l of labels) counts[l] = (counts[l] || 0) + 1;
  return Object.entries(counts).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0][0];
}

function candidateSplits(rows, predicates) {
  const splits = [];
  for (const p of predicates) {
    const vals = [...new Set(rows.map((r) => r.f[p.name]).filter((v) => v !== null && v !== undefined))];
    if (p.type === 'boolean') {
      if (vals.length > 1) splits.push({ yes: { pred: p.name, op: '=', value: true }, no: { pred: p.name, op: '=', value: false } });
    } else if (p.type === 'count') {
      const sorted = vals.map(Number).sort((a, b) => a - b);
      for (let i = 1; i < sorted.length; i++)
        splits.push({ yes: { pred: p.name, op: '>=', value: sorted[i] }, no: { pred: p.name, op: '<', value: sorted[i] } });
    } else {
      if (vals.length > 1)
        for (const v of vals) splits.push({ yes: { pred: p.name, op: '=', value: v }, no: { pred: p.name, op: '!=', value: v } });
    }
  }
  return splits;
}

function grow(rows, predicates, depth, maxDepth, path) {
  const labels = rows.map((r) => r.y);
  const leaf = { leaf: true, label: majority(labels), support: rows.length, correct: labels.filter((l) => l === majority(labels)).length, path };
  if (depth >= maxDepth || gini(labels) === 0 || rows.length < 2) return leaf;
  let best = null;
  const g0 = gini(labels);
  for (const s of candidateSplits(rows, predicates)) {
    const yes = rows.filter((r) => condHolds(s.yes, r.f));
    const no = rows.filter((r) => !condHolds(s.yes, r.f));
    if (!yes.length || !no.length) continue;
    const g = (yes.length * gini(yes.map((r) => r.y)) + no.length * gini(no.map((r) => r.y))) / rows.length;
    const gain = g0 - g;
    if (gain > 1e-9 && (!best || gain > best.gain)) best = { gain, s, yes, no };
  }
  if (!best) return leaf;
  const yesNode = grow(best.yes, predicates, depth + 1, maxDepth, [...path, best.s.yes]);
  const noNode = grow(best.no, predicates, depth + 1, maxDepth, [...path, best.s.no]);
  if (yesNode.leaf && noNode.leaf && yesNode.label === noNode.label)
    return { ...leaf, label: yesNode.label };
  return { leaf: false, yes: yesNode, no: noNode };
}

function leaves(node, out = []) {
  if (node.leaf) out.push(node);
  else { leaves(node.yes, out); leaves(node.no, out); }
  return out;
}

/** Merge redundant conditions on the same predicate (e.g. x >= 1 AND x >= 2 -> x >= 2). */
export function simplifyConds(conds) {
  const out = [];
  const lower = {}, upper = {};
  for (const c of conds) {
    if (c.op === '>=') lower[c.pred] = Math.max(lower[c.pred] ?? -Infinity, Number(c.value));
    else if (c.op === '<') upper[c.pred] = Math.min(upper[c.pred] ?? Infinity, Number(c.value));
    else if (!out.some((o) => o.pred === c.pred && o.op === c.op && o.value === c.value)) out.push(c);
  }
  // an "= v" makes "!= w" on the same predicate redundant
  const eqPreds = new Set(out.filter((c) => c.op === '=').map((c) => c.pred));
  const kept = out.filter((c) => !(c.op === '!=' && eqPreds.has(c.pred)));
  for (const [p, v] of Object.entries(lower)) kept.push({ pred: p, op: '>=', value: v });
  for (const [p, v] of Object.entries(upper)) kept.push({ pred: p, op: '<', value: v });
  return kept;
}

/**
 * @param {Record<string,string>} manualLabels imageId -> class
 * @param {Record<string,Record<string,any>>} features imageId -> predicate values
 * @param {{name:string,type:string}[]} predicates
 * @param {{maxDepth?: number}} [opts]
 * @returns {Rule[]}
 */
export function learnRules(manualLabels, features, predicates, opts = {}) {
  const rows = Object.entries(manualLabels)
    .filter(([id]) => features[id])
    .map(([id, y]) => ({ id, y, f: features[id] }));
  if (!rows.length) return [];
  const tree = grow(rows, predicates, 0, opts.maxDepth ?? 4, []);
  const ls = leaves(tree).sort((a, b) => b.support - a.support);
  return ls.map((l) => {
    const conds = simplifyConds(l.path);
    return conds.length
      ? { conds, label: l.label, enabled: true, support: l.support }
      : { conds: [], label: l.label, enabled: true, isDefault: true, support: l.support };
  });
}
