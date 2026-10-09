// Wrangling DSL: grammar, tool_2 evaluate (syntaxCheck), tool_3 translate (explain),
// tool_5 extract (provenance).
//
// A script is a sequence of lines:   output = op(arg, arg, ...)
// Lines starting with # are comments. Arguments are:
//   bare identifiers  -> table references
//   "strings"         -> column names, expressions, enum values
//   numbers, true/false/null
//   ["lists", ...]    -> lists of strings/scalars
//   {"maps": "..."}   -> string -> scalar maps

export const AGGS = ['sum', 'mean', 'min', 'max', 'count', 'first', 'last', 'nunique', 'median'];

// Arg kinds: T table, S string, V scalar, N number, L list, M map, E:<a|b> enum string, T+ variadic tables
export const OPS = {
  filter:  { args: ['T', 'S'], doc: 'filter(table, "condition") — keep rows where the pandas query condition holds' },
  select:  { args: ['T', 'L'], doc: 'select(table, ["col", ...]) — keep only these columns, in this order' },
  drop:    { args: ['T', 'L'], doc: 'drop(table, ["col", ...]) — remove these columns' },
  rename:  { args: ['T', 'M'], doc: 'rename(table, {"old": "new"}) — rename columns' },
  derive:  { args: ['T', 'S', 'S'], doc: 'derive(table, "new_col", "expression") — add/overwrite a column computed with a pandas eval expression over columns' },
  sort:    { args: ['T', 'L', 'E:asc|desc'], doc: 'sort(table, ["col", ...], "asc"|"desc")' },
  group:   { args: ['T', 'L', 'M'], doc: 'group(table, ["key", ...], {"out_col": "agg(col)"}) — group and aggregate; agg in ' + AGGS.join(', ') },
  join:    { args: ['T', 'T', 'L', 'E:inner|left|right|outer'], doc: 'join(left, right, ["key", ...], "inner"|"left"|"right"|"outer")' },
  concat:  { args: ['T+'], doc: 'concat(t1, t2, ...) — stack rows of two or more tables' },
  fill:    { args: ['T', 'S', 'V'], doc: 'fill(table, "col", value) — replace missing values in a column' },
  dedupe:  { args: ['T', 'L'], doc: 'dedupe(table, ["col", ...]) — drop duplicate rows judged on these columns ([] = all columns)' },
  replace: { args: ['T', 'S', 'V', 'V'], doc: 'replace(table, "col", old, new) — replace exact values in a column' },
  split:   { args: ['T', 'S', 'S', 'L'], doc: 'split(table, "col", "separator", ["new1", "new2", ...]) — split a text column into new columns' },
  cast:    { args: ['T', 'S', 'E:int|float|str|date|bool'], doc: 'cast(table, "col", "int"|"float"|"str"|"date"|"bool")' },
  pivot:   { args: ['T', 'S', 'S', 'S', 'E:' + AGGS.join('|')], doc: 'pivot(table, "index_col", "columns_col", "values_col", "agg") — long to wide' },
  unpivot: { args: ['T', 'L', 'S', 'S'], doc: 'unpivot(table, ["id_col", ...], "variable_name", "value_name") — wide to long' },
  limit:   { args: ['T', 'N'], doc: 'limit(table, n) — keep the first n rows' },
};

export function dslReference() {
  return Object.values(OPS).map((o) => '- ' + o.doc).join('\n');
}

// ---------- tokenizer / parser ----------

class DslError extends Error {
  constructor(message, col) { super(message); this.col = col; }
}

function tokenize(src) {
  const toks = [];
  let i = 0;
  while (i < src.length) {
    const c = src[i];
    if (/\s/.test(c)) { i++; continue; }
    if (c === '#') break;
    if ('()[]{},:='.includes(c)) { toks.push({ t: c, col: i + 1 }); i++; continue; }
    if (c === '"' || c === "'") {
      let j = i + 1, s = '';
      while (j < src.length && src[j] !== c) {
        if (src[j] === '\\' && j + 1 < src.length) { s += src[j + 1]; j += 2; continue; }
        s += src[j++];
      }
      if (j >= src.length) throw new DslError('unterminated string', i + 1);
      toks.push({ t: 'str', v: s, col: i + 1 });
      i = j + 1; continue;
    }
    const num = /^-?\d+(\.\d+)?/.exec(src.slice(i));
    if (num) { toks.push({ t: 'num', v: Number(num[0]), col: i + 1 }); i += num[0].length; continue; }
    const id = /^[A-Za-z_][A-Za-z0-9_]*/.exec(src.slice(i));
    if (id) { toks.push({ t: 'id', v: id[0], col: i + 1 }); i += id[0].length; continue; }
    throw new DslError(`unexpected character '${c}'`, i + 1);
  }
  return toks;
}

function parseValue(toks, p) {
  const tok = toks[p.i];
  if (!tok) throw new DslError('unexpected end of line', undefined);
  if (tok.t === 'str') { p.i++; return { kind: 'str', v: tok.v }; }
  if (tok.t === 'num') { p.i++; return { kind: 'num', v: tok.v }; }
  if (tok.t === 'id') {
    p.i++;
    if (tok.v === 'true' || tok.v === 'false') return { kind: 'bool', v: tok.v === 'true' };
    if (tok.v === 'null') return { kind: 'null', v: null };
    return { kind: 'ref', v: tok.v };
  }
  if (tok.t === '[') {
    p.i++;
    const items = [];
    while (toks[p.i] && toks[p.i].t !== ']') {
      items.push(parseValue(toks, p));
      if (toks[p.i] && toks[p.i].t === ',') p.i++;
      else if (!toks[p.i] || toks[p.i].t !== ']') throw new DslError("expected ',' or ']' in list", toks[p.i]?.col);
    }
    if (!toks[p.i]) throw new DslError("missing ']'", tok.col);
    p.i++;
    return { kind: 'list', v: items };
  }
  if (tok.t === '{') {
    p.i++;
    const entries = [];
    while (toks[p.i] && toks[p.i].t !== '}') {
      const k = toks[p.i];
      if (k.t !== 'str' && k.t !== 'id') throw new DslError('map keys must be strings', k.col);
      p.i++;
      if (!toks[p.i] || toks[p.i].t !== ':') throw new DslError("expected ':' in map", toks[p.i]?.col);
      p.i++;
      entries.push([k.v, parseValue(toks, p)]);
      if (toks[p.i] && toks[p.i].t === ',') p.i++;
      else if (!toks[p.i] || toks[p.i].t !== '}') throw new DslError("expected ',' or '}' in map", toks[p.i]?.col);
    }
    if (!toks[p.i]) throw new DslError("missing '}'", tok.col);
    p.i++;
    return { kind: 'map', v: entries };
  }
  throw new DslError(`unexpected '${tok.t}'`, tok.col);
}

export function parseLine(src) {
  const toks = tokenize(src);
  if (toks.length === 0) return null;
  if (toks[0].t !== 'id') throw new DslError('a step must start with an output table name', toks[0].col);
  if (!toks[1] || toks[1].t !== '=') throw new DslError("expected '=' after the output name", toks[1]?.col);
  if (!toks[2] || toks[2].t !== 'id') throw new DslError('expected an operation name', toks[2]?.col);
  if (!toks[3] || toks[3].t !== '(') throw new DslError("expected '(' after the operation", toks[3]?.col);
  const p = { i: 4 };
  const args = [];
  while (toks[p.i] && toks[p.i].t !== ')') {
    args.push(parseValue(toks, p));
    if (toks[p.i] && toks[p.i].t === ',') p.i++;
    else if (!toks[p.i] || toks[p.i].t !== ')') throw new DslError("expected ',' or ')'", toks[p.i]?.col);
  }
  if (!toks[p.i]) throw new DslError("missing ')'", toks[3].col);
  if (p.i + 1 < toks.length) throw new DslError('unexpected text after ")"', toks[p.i + 1].col);
  return { out: toks[0].v, op: toks[2].v, args };
}

/** Parse a whole script. Returns {steps:[{line, out, op, args, src}], errors:[{line, message}]} */
export function parseScript(script) {
  const steps = [], errors = [];
  String(script ?? '').split('\n').forEach((src, idx) => {
    const line = idx + 1;
    try {
      const st = parseLine(src);
      if (st) steps.push({ line, ...st, src: src.trim() });
    } catch (e) {
      errors.push({ line, message: e.message + (e.col ? ` (column ${e.col})` : '') });
    }
  });
  return { steps, errors };
}

// ---------- tool_2 evaluate: syntax check (with schema propagation) ----------

const isScalar = (a) => ['str', 'num', 'bool', 'null'].includes(a.kind);
const listStrings = (a) => a.v.map((x) => x.v);

function checkArgs(step, schemas, errors) {
  const spec = OPS[step.op];
  const err = (message) => errors.push({ line: step.line, message });
  if (!spec) { err(`unknown operation '${step.op}'. Known: ${Object.keys(OPS).join(', ')}`); return false; }
  if (spec.args[0] === 'T+') {
    if (step.args.length < 2) err('concat needs at least two tables');
    step.args.forEach((a) => { if (a.kind !== 'ref') err('concat arguments must be table names'); });
  } else if (step.args.length !== spec.args.length) {
    err(`${step.op} expects ${spec.args.length} arguments, got ${step.args.length} — ${spec.doc}`);
    return false;
  }
  if (spec.args[0] !== 'T+') {
    spec.args.forEach((kind, i) => {
      const a = step.args[i];
      if (kind === 'T' && a.kind !== 'ref') err(`argument ${i + 1} of ${step.op} must be a table name (unquoted)`);
      if (kind === 'S' && a.kind !== 'str') err(`argument ${i + 1} of ${step.op} must be a quoted string`);
      if (kind === 'N' && a.kind !== 'num') err(`argument ${i + 1} of ${step.op} must be a number`);
      if (kind === 'V' && !isScalar(a)) err(`argument ${i + 1} of ${step.op} must be a value (string, number, true/false, null)`);
      if (kind === 'L' && (a.kind !== 'list' || !a.v.every(isScalar))) err(`argument ${i + 1} of ${step.op} must be a list like ["a", "b"]`);
      if (kind === 'M' && (a.kind !== 'map' || !a.v.every(([, v]) => isScalar(v)))) err(`argument ${i + 1} of ${step.op} must be a map like {"a": "b"}`);
      if (kind.startsWith('E:')) {
        const allowed = kind.slice(2).split('|');
        if (a.kind !== 'str' || !allowed.includes(a.v)) err(`argument ${i + 1} of ${step.op} must be one of ${allowed.map((x) => `"${x}"`).join(', ')}`);
      }
    });
  }
  // table references must exist
  step.args.forEach((a) => {
    if (a.kind === 'ref' && !(a.v in schemas)) err(`unknown table '${a.v}' (not an input table and not defined on an earlier line)`);
  });
  return true;
}

function needCols(step, schema, cols, errors, what = 'column') {
  if (!schema) return;
  for (const c of cols) {
    if (!schema.includes(c)) errors.push({ line: step.line, message: `${what} '${c}' does not exist in '${step.args[0].v}' (columns: ${schema.join(', ')})` });
  }
}

/** Propagate column lists through a step; returns output columns or null when unknown. */
function outputSchema(step, schemas, errors) {
  const a = step.args;
  const S = (i) => (a[i]?.kind === 'ref' ? schemas[a[i].v] : null);
  const src = S(0);
  switch (step.op) {
    case 'filter': case 'sort': case 'dedupe': case 'fill': case 'replace': case 'cast': case 'limit': {
      if (step.op === 'sort' || step.op === 'dedupe') needCols(step, src, listStrings(a[1]), errors);
      if (['fill', 'replace', 'cast'].includes(step.op)) needCols(step, src, [a[1].v], errors);
      return src ? [...src] : null;
    }
    case 'select': needCols(step, src, listStrings(a[1]), errors); return listStrings(a[1]);
    case 'drop': {
      needCols(step, src, listStrings(a[1]), errors);
      const d = listStrings(a[1]);
      return src ? src.filter((c) => !d.includes(c)) : null;
    }
    case 'rename': {
      needCols(step, src, a[1].v.map(([k]) => k), errors);
      const m = Object.fromEntries(a[1].v.map(([k, v]) => [k, v.v]));
      return src ? src.map((c) => m[c] ?? c) : null;
    }
    case 'derive': return src ? (src.includes(a[1].v) ? [...src] : [...src, a[1].v]) : null;
    case 'group': {
      needCols(step, src, listStrings(a[1]), errors);
      const outs = [];
      for (const [k, v] of a[2].v) {
        const m = /^\s*(\w+)\s*\(\s*([^)]*?)\s*\)\s*$/.exec(String(v.v));
        if (!m || !AGGS.includes(m[1])) {
          errors.push({ line: step.line, message: `aggregation '${v.v}' must look like "sum(col)" with one of ${AGGS.join(', ')}` });
        } else if (!(m[1] === 'count' && (m[2] === '' || m[2] === '*'))) {
          needCols(step, src, [m[2].replace(/^["']|["']$/g, '')], errors);
        }
        outs.push(k);
      }
      return [...listStrings(a[1]), ...outs];
    }
    case 'join': {
      const right = S(1);
      const keys = listStrings(a[2]);
      needCols(step, src, keys, errors, 'join key');
      if (right) {
        for (const k of keys) if (!right.includes(k)) errors.push({ line: step.line, message: `join key '${k}' does not exist in '${a[1].v}' (columns: ${right.join(', ')})` });
      }
      if (!src || !right) return null;
      const out = [...src];
      for (const c of right) {
        if (keys.includes(c)) continue;
        if (out.includes(c)) { out[out.indexOf(c)] = c + '_x'; out.push(c + '_y'); } else out.push(c);
      }
      return out;
    }
    case 'concat': {
      const all = a.map((x) => schemas[x.v]);
      if (all.some((s) => !s)) return null;
      const out = [];
      all.flat().forEach((c) => { if (!out.includes(c)) out.push(c); });
      return out;
    }
    case 'split': needCols(step, src, [a[1].v], errors); return src ? [...src, ...listStrings(a[3]).filter((c) => !src.includes(c))] : null;
    case 'pivot': needCols(step, src, [a[1].v, a[2].v, a[3].v], errors); return null; // depends on data
    case 'unpivot': needCols(step, src, listStrings(a[1]), errors); return [...listStrings(a[1]), a[2].v, a[3].v];
    default: return null;
  }
}

/**
 * tool_2 evaluate. tables: [{name, columns}]. Returns syntax_check record
 * {ok, errors:[{line, message}], steps:n}
 */
export function syntaxCheck(script, tables = []) {
  const { steps, errors } = parseScript(script);
  const schemas = Object.fromEntries(tables.map((t) => [t.name, [...t.columns]]));
  const inputs = new Set(Object.keys(schemas));
  if (steps.length === 0 && errors.length === 0) errors.push({ line: 1, message: 'the script has no steps' });
  for (const step of steps) {
    if (inputs.has(step.out)) errors.push({ line: step.line, message: `'${step.out}' is an input table; choose a new output name` });
    else if (step.out in schemas) errors.push({ line: step.line, message: `'${step.out}' is already defined on an earlier line; every step needs a new output name` });
    const shapeOk = checkArgs(step, schemas, errors);
    let out = null;
    if (shapeOk && OPS[step.op]) {
      try { out = outputSchema(step, schemas, errors); } catch { out = null; }
    }
    if (!(step.out in schemas)) schemas[step.out] = out;
  }
  errors.sort((x, y) => x.line - y.line);
  return { ok: errors.length === 0, errors, steps: steps.length };
}

// ---------- tool_3 translate: script -> explanation ----------

const q = (s) => `“${s}”`;
const qs = (list) => list.map(q).join(', ');
const val = (a) => (a.kind === 'str' ? q(a.v) : a.kind === 'null' ? 'empty' : String(a.v));

function explainStep(st) {
  const a = st.args;
  const T = (i) => `**${a[i]?.v}**`;
  const L = (i) => qs(listStrings(a[i]));
  switch (st.op) {
    case 'filter': return `Keep only the rows of ${T(0)} where ${a[1].v}.`;
    case 'select': return `Keep only the columns ${L(1)} of ${T(0)}.`;
    case 'drop': return `Remove the columns ${L(1)} from ${T(0)}.`;
    case 'rename': return `In ${T(0)}, rename ${a[1].v.map(([k, v]) => `${q(k)} to ${q(v.v)}`).join(', ')}.`;
    case 'derive': return `Add a column ${q(a[1].v)} to ${T(0)} computed as ${a[2].v}.`;
    case 'sort': return `Sort ${T(0)} by ${L(1)} in ${a[2].v === 'desc' ? 'descending' : 'ascending'} order.`;
    case 'group': return `Group ${T(0)} by ${L(1)} and compute ${a[2].v.map(([k, v]) => `${q(k)} = ${v.v}`).join(', ')}.`;
    case 'join': return `Combine ${T(0)} with ${T(1)} by matching ${L(2)} (${a[3].v} join).`;
    case 'concat': return `Stack the rows of ${a.map((x) => `**${x.v}**`).join(' and ')} into one table.`;
    case 'fill': return `In ${T(0)}, fill missing values of ${q(a[1].v)} with ${val(a[2])}.`;
    case 'dedupe': return a[1].v.length ? `Remove duplicate rows from ${T(0)} that share ${L(1)}.` : `Remove fully duplicated rows from ${T(0)}.`;
    case 'replace': return `In ${T(0)}, replace ${val(a[2])} with ${val(a[3])} in column ${q(a[1].v)}.`;
    case 'split': return `Split column ${q(a[1].v)} of ${T(0)} at ${q(a[2].v)} into ${L(3)}.`;
    case 'cast': return `Convert column ${q(a[1].v)} of ${T(0)} to ${a[2].v}.`;
    case 'pivot': return `Reshape ${T(0)} wide: one row per ${q(a[1].v)}, one column per ${q(a[2].v)}, filled with the ${a[4].v} of ${q(a[3].v)}.`;
    case 'unpivot': return `Reshape ${T(0)} long: keep ${L(1)} and turn the other columns into ${q(a[2].v)} / ${q(a[3].v)} pairs.`;
    case 'limit': return `Keep the first ${a[1].v} rows of ${T(0)}.`;
    default: return `Apply ${st.op} to ${a.filter((x) => x.kind === 'ref').map((x) => `**${x.v}**`).join(', ')}.`;
  }
}

/** tool_3 translate. Returns explanation: [{line, out, text}] */
export function explain(script) {
  const { steps, errors } = parseScript(script);
  const items = steps.map((st) => {
    let text;
    try { text = explainStep(st); } catch { text = `Apply ${st.op} (arguments could not be explained).`; }
    return { line: st.line, out: st.out, text: `${text} Call the result **${st.out}**.` };
  });
  for (const e of errors) items.push({ line: e.line, out: null, text: `Line ${e.line} could not be read: ${e.message}.` });
  return items.sort((x, y) => x.line - y.line);
}

// ---------- tool_5 extract: provenance graph ----------

/**
 * tool_5 extract. inputNames: input table names; resultTables: [{name, rows}] (optional).
 * Returns {nodes:[{id, kind:'input'|'intermediate'|'output', rows?}], edges:[{from, to, op, line}]}
 */
export function provenance(script, inputNames = [], resultTables = []) {
  const { steps } = parseScript(script);
  const nodes = new Map();
  const rowsOf = Object.fromEntries(resultTables.map((t) => [t.name, t.rows?.length ?? null]));
  for (const n of inputNames) nodes.set(n, { id: n, kind: 'input', rows: rowsOf[n] ?? null });
  const edges = [];
  const used = new Set();
  for (const st of steps) {
    if (!nodes.has(st.out)) nodes.set(st.out, { id: st.out, kind: 'intermediate', rows: rowsOf[st.out] ?? null, op: st.op, line: st.line });
    for (const a of st.args) {
      if (a.kind !== 'ref') continue;
      if (!nodes.has(a.v)) nodes.set(a.v, { id: a.v, kind: 'input', rows: null });
      edges.push({ from: a.v, to: st.out, op: st.op, line: st.line });
      used.add(a.v);
    }
  }
  for (const n of nodes.values()) if (n.kind === 'intermediate' && !used.has(n.id)) n.kind = 'output';
  return { nodes: [...nodes.values()], edges };
}
