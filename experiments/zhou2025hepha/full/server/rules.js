// rules (artifact formal)*: class-specific Horn clauses over visual predicates.
//
// Syntax (one clause per line):
//   house :- triangle(X), square(Y), above(X, Y).
//   target :- circle(X), square(Y), inside(X, Y), not star(_).
//   outdoor_scene :- sky.
//
// Predicates come from the predicate_config vocabulary:
//   object types and attributes are unary   p(X)
//   relations are binary                      r(X, Y)
//   scene attributes are 0-ary                s
// Distinct variables bind distinct objects. `_` is an anonymous variable.
// `not L` is negation as failure (no binding of L's unbound variables exists).

export const VAR_NAMES = ['X', 'Y', 'Z', 'W', 'V', 'U'];

/** Normalize a vocabulary term to a predicate name. */
export function norm(s) {
  return String(s ?? '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

/** Build the predicate signature table from a predicate_config. */
export function vocabulary(cfg) {
  const arity = new Map();
  const kind = new Map();
  for (const t of cfg.objectTypes ?? []) { arity.set(norm(t.name ?? t), 1); kind.set(norm(t.name ?? t), 'object'); }
  for (const t of cfg.attributes ?? []) { arity.set(norm(t.name ?? t), 1); kind.set(norm(t.name ?? t), 'attribute'); }
  for (const t of cfg.relations ?? []) { arity.set(norm(t.name ?? t), 2); kind.set(norm(t.name ?? t), 'relation'); }
  for (const t of cfg.sceneAttributes ?? []) { arity.set(norm(t.name ?? t), 0); kind.set(norm(t.name ?? t), 'scene'); }
  return { arity, kind };
}

// ---------- formatting ----------

export function formatLiteral(l) {
  const core = l.args.length ? `${l.pred}(${l.args.join(', ')})` : l.pred;
  return l.neg ? `not ${core}` : core;
}

export function formatClause(c) {
  const body = c.body.length ? c.body.map(formatLiteral).join(', ') : 'true';
  return `${c.head} :- ${body}.`;
}

/** Canonical signature (variables renamed by first appearance, literals sorted) used for banning. */
export function clauseSignature(c) {
  const map = new Map();
  const ren = (a) => {
    if (a === '_') return '_';
    if (!map.has(a)) map.set(a, `V${map.size}`);
    return map.get(a);
  };
  const lits = c.body.map((l) => formatLiteral({ ...l, args: l.args.map(ren) }));
  return `${c.head} :- ${lits.sort().join(', ')}`;
}

// ---------- parsing ----------

/**
 * Parse rule text into clauses. Validates predicates and arity against the vocabulary
 * and heads against the class list. Throws an Error with a line number on failure.
 */
export function parseRules(text, cfg) {
  const { arity } = vocabulary(cfg);
  const classes = new Set((cfg.classes ?? []).map(norm));
  const clauses = [];
  const lines = String(text).split('\n');
  lines.forEach((raw, i) => {
    let line = raw.replace(/%.*$/, '').trim();
    if (!line) return;
    const lineNo = i + 1;
    const locked = /^@locked\s+/.test(line);
    line = line.replace(/^@locked\s+/, '');
    const m = line.match(/^([a-z0-9_]+)\s*:-\s*(.*?)\.?\s*$/i);
    if (!m) throw new Error(`Line ${lineNo}: expected "class :- literal, literal."`);
    const head = norm(m[1]);
    if (classes.size && !classes.has(head)) throw new Error(`Line ${lineNo}: unknown class "${head}"`);
    const body = [];
    const bodyText = m[2].trim();
    if (bodyText && bodyText !== 'true') {
      for (const part of splitTopLevel(bodyText)) {
        const lm = part.trim().match(/^(not\s+)?([a-z0-9_]+)\s*(?:\(([^)]*)\))?$/i);
        if (!lm) throw new Error(`Line ${lineNo}: cannot read literal "${part.trim()}"`);
        const pred = norm(lm[2]);
        const args = lm[3] ? lm[3].split(',').map((a) => a.trim()) : [];
        if (!arity.has(pred)) throw new Error(`Line ${lineNo}: unknown predicate "${pred}"`);
        if (arity.get(pred) !== args.length)
          throw new Error(`Line ${lineNo}: "${pred}" takes ${arity.get(pred)} argument(s), got ${args.length}`);
        for (const a of args) if (!/^([A-Z][A-Za-z0-9]*|_)$/.test(a)) throw new Error(`Line ${lineNo}: "${a}" is not a variable`);
        body.push({ pred, args, neg: !!lm[1] });
      }
    }
    clauses.push({ head, body, locked });
  });
  return clauses;
}

function splitTopLevel(s) {
  const out = [];
  let depth = 0, cur = '';
  for (const ch of s) {
    if (ch === '(') depth++;
    if (ch === ')') depth--;
    if (ch === ',' && depth === 0) { out.push(cur); cur = ''; } else cur += ch;
  }
  if (cur.trim()) out.push(cur);
  return out;
}

// ---------- facts and matching ----------

/** Compile a visual_features record into indexed ground facts. */
export function compileFacts(features) {
  const objects = (features?.objects ?? []).map((o) => ({
    id: o.id,
    preds: new Set([norm(o.type), ...(o.attributes ?? []).map(norm)]),
  }));
  const rel = new Map();
  for (const r of features?.relations ?? []) {
    const p = norm(r.predicate);
    if (!rel.has(p)) rel.set(p, []);
    rel.get(p).push([r.subject, r.object]);
  }
  const scene = new Set((features?.scene ?? []).map(norm));
  return { objects, rel, scene };
}

/** Does the clause body hold in the image facts? */
export function covers(body, facts) {
  return solve(body, 0, new Map(), facts);
}

function solve(lits, i, binding, facts) {
  if (i === lits.length) return true;
  const lit = lits[i];
  if (lit.neg) {
    const pos = { ...lit, neg: false };
    if (solve([pos], 0, new Map(binding), facts)) return false;
    return solve(lits, i + 1, binding, facts);
  }
  for (const b of bindingsFor(lit, binding, facts)) {
    if (solve(lits, i + 1, b, facts)) return true;
  }
  return false;
}

function* bindingsFor(lit, binding, facts) {
  const used = new Set(binding.values());
  if (lit.args.length === 0) {
    if (facts.scene.has(lit.pred)) yield binding;
    return;
  }
  if (lit.args.length === 1) {
    const [a] = lit.args;
    if (a !== '_' && binding.has(a)) {
      const o = facts.objects.find((x) => x.id === binding.get(a));
      if (o && o.preds.has(lit.pred)) yield binding;
      return;
    }
    for (const o of facts.objects) {
      if (!o.preds.has(lit.pred)) continue;
      if (a === '_') { yield binding; return; }
      if (used.has(o.id)) continue;
      const nb = new Map(binding); nb.set(a, o.id); yield nb;
    }
    return;
  }
  const [a, b] = lit.args;
  for (const [s, o] of facts.rel.get(lit.pred) ?? []) {
    if (s === o) continue;
    const nb = new Map(binding);
    if (!bindArg(nb, a, s, used)) continue;
    if (!bindArg(nb, b, o, used, nb.get(a))) continue;
    yield nb;
  }
}

function bindArg(map, v, obj, used, otherNew) {
  if (v === '_') return true;
  if (map.has(v)) return map.get(v) === obj;
  if (used.has(obj) || otherNew === obj) return false;
  map.set(v, obj);
  return true;
}

/** Laplace-corrected precision of a clause on training examples. */
export function confidence(stats) {
  if (!stats) return 0.5;
  return (stats.p + 1) / (stats.p + stats.n + 2);
}
