// [tool generate]: FOIL-based induction of class-specific rules from manually labeled examples.
import { VAR_NAMES, vocabulary, covers, clauseSignature, norm } from './rules.js';

const DEFAULTS = { maxLiterals: 5, maxVars: 4, maxClauses: 6, minPrecision: 0.7, maxBanRetries: 25 };

/**
 * @param {Array<{id:string,label:string,facts:object}>} examples  manual_labels joined with visual_features
 * @param {object} cfg  predicate_config
 * @param {{locked?:Array, banned?:string[]}} constraints  locked clauses are kept verbatim; banned signatures are never produced
 * @returns {Array<{id,head,body,locked,stats}>} rules
 */
export function induceRules(examples, cfg, constraints = {}, options = {}) {
  const opts = { ...DEFAULTS, ...options };
  const banned = new Set(constraints.banned ?? []);
  const locked = constraints.locked ?? [];
  const refinements = candidateLiterals(cfg);
  const rules = [];
  let n = 0;
  for (const cls of (cfg.classes ?? []).map(norm)) {
    const pos = examples.filter((e) => e.label === cls);
    const neg = examples.filter((e) => e.label !== cls);
    const classLocked = locked.filter((c) => c.head === cls);
    let remaining = pos;
    for (const c of classLocked) {
      rules.push({ ...c, id: `r${++n}`, locked: true, stats: clauseStats(c.body, pos, neg) });
      remaining = remaining.filter((e) => !covers(c.body, e.facts));
    }
    let learned = 0;
    while (remaining.length > 0 && learned < opts.maxClauses) {
      const body = learnClause(cls, remaining, neg, refinements, banned, opts);
      if (!body) break;
      const covered = remaining.filter((e) => covers(body, e.facts));
      if (covered.length === 0) break;
      rules.push({ id: `r${++n}`, head: cls, body, locked: false, stats: clauseStats(body, pos, neg) });
      remaining = remaining.filter((e) => !covers(body, e.facts));
      learned++;
    }
  }
  return rules;
}

export function clauseStats(body, pos, neg) {
  return {
    p: pos.filter((e) => covers(body, e.facts)).length,
    n: neg.filter((e) => covers(body, e.facts)).length,
  };
}

/** Grow one clause greedily by FOIL gain; re-grow avoiding banned clauses. */
function learnClause(head, pos, neg, refinements, banned, opts) {
  const forbidden = new Set(); // "prefixSig||literal" pairs ruled out by bans
  for (let attempt = 0; attempt <= opts.maxBanRetries; attempt++) {
    const body = growClause(head, pos, neg, refinements, forbidden, opts);
    if (!body || body.length === 0) return null;
    const sig = clauseSignature({ head, body });
    if (!banned.has(sig)) {
      const p = pos.filter((e) => covers(body, e.facts)).length;
      const n = neg.filter((e) => covers(body, e.facts)).length;
      if (p === 0 || p / (p + n) < opts.minPrecision) return null;
      return body;
    }
    const prefix = body.slice(0, -1);
    forbidden.add(key(head, prefix, body[body.length - 1]));
  }
  return null;
}

const key = (head, prefix, lit) => `${clauseSignature({ head, body: prefix })}||${litKey(lit, prefix)}`;
const litKey = (lit, prefix) => clauseSignature({ head: '', body: [...prefix, lit] });

function growClause(head, pos, neg, refinements, forbidden, opts) {
  const body = [];
  let P = pos, N = neg;
  while (N.length > 0 && body.length < opts.maxLiterals) {
    const vars = varsOf(body);
    let best = null;
    for (const lit of refine(refinements, vars, opts.maxVars)) {
      if (forbidden.has(key(head, body, lit))) continue;
      if (body.length === 0 && lit.neg) continue; // a clause starts with a positive literal
      const nb = [...body, lit];
      const p1 = P.filter((e) => covers(nb, e.facts));
      if (p1.length === 0) continue;
      const n1 = N.filter((e) => covers(nb, e.facts));
      const g = foilGain(P.length, N.length, p1.length, n1.length);
      // tie-break: prefer positive literals and fewer new variables
      const score = g - (lit.neg ? 1e-6 : 0) - 1e-7 * (varsOf(nb).length - vars.length);
      if (!best || score > best.score) best = { lit, score, g, p1, n1 };
    }
    if (!best || best.g <= 0) break;
    body.push(best.lit);
    P = best.p1;
    N = best.n1;
  }
  return body;
}

export function foilGain(p0, n0, p1, n1) {
  if (p1 === 0) return 0;
  const info = (p, n) => Math.log2(p / (p + n));
  return p1 * (info(p1, n1) - info(p0, n0));
}

function varsOf(body) {
  const s = [];
  for (const l of body) for (const a of l.args) if (a !== '_' && !s.includes(a)) s.push(a);
  return s;
}

function candidateLiterals(cfg) {
  const { arity } = vocabulary(cfg);
  return [...arity.entries()].map(([pred, ar]) => ({ pred, ar }));
}

function* refine(preds, vars, maxVars) {
  const fresh = vars.length < maxVars ? VAR_NAMES[vars.length] : null;
  for (const { pred, ar } of preds) {
    if (ar === 0) {
      yield { pred, args: [], neg: false };
      yield { pred, args: [], neg: true };
    } else if (ar === 1) {
      if (fresh) yield { pred, args: [fresh], neg: false };
      for (const v of vars) {
        yield { pred, args: [v], neg: false };
        yield { pred, args: [v], neg: true };
      }
      yield { pred, args: ['_'], neg: true };
    } else {
      const opts = fresh ? [...vars, fresh] : vars;
      for (const a of opts)
        for (const b of opts) {
          if (a === b) continue;
          if (a === fresh && b === fresh) continue;
          const isNew = a === fresh || b === fresh;
          yield { pred, args: [a, b], neg: false };
          if (!isNew) yield { pred, args: [a, b], neg: true };
        }
    }
  }
}
