// Wrangling DSL shared by browser and server.
//   script_1 (artifact formal)       — text, one command per line: `out = op(arg, ..., key=value)`
//   tool_2 evaluate → syntax_check_1 — checkScript()
//   tool_3 translate → explanation_1 — explainScript()

// ---------------------------------------------------------------- operations
// Param types: T table, Ts list of tables, C column, Cs list of columns, S string,
// N number, V scalar, B bool, A aggregation list, E:<a|b> enum string.
export const OPERATIONS = {
  select_columns: { params: [['table', 'T'], ['columns', 'Cs']], doc: 'keep only the listed columns, in that order' },
  drop_columns: { params: [['table', 'T'], ['columns', 'Cs']], doc: 'remove the listed columns' },
  rename_column: { params: [['table', 'T'], ['column', 'C'], ['new_name', 'S']], doc: 'rename one column' },
  reorder_columns: { params: [['table', 'T'], ['columns', 'Cs']], doc: 'put the listed columns first, in that order; others follow' },
  move_column: { params: [['table', 'T'], ['column', 'C'], ['position', 'N']], doc: 'move a column to a 0-based position' },
  filter_rows: {
    params: [['table', 'T'], ['column', 'C'], ['operator', 'E:==|!=|>|>=|<|<=|contains|startswith|endswith|in|not_in|is_null|not_null'], ['value', 'V?']],
    doc: 'keep rows where `column operator value` holds (value is a list for in/not_in, omitted for is_null/not_null)',
  },
  sort_rows: { params: [['table', 'T'], ['columns', 'Cs'], ['descending', 'B?']], doc: 'sort rows by columns' },
  derive_column: { params: [['table', 'T'], ['name', 'S'], ['expression', 'S']], doc: 'add/overwrite a column computed per row; reference columns as {column name}, e.g. "{price} * {qty}"' },
  replace_values: { params: [['table', 'T'], ['column', 'C'], ['old', 'V'], ['new', 'V']], doc: 'replace every cell equal to old with new in a column' },
  fill_missing: { params: [['table', 'T'], ['column', 'C'], ['value', 'V']], doc: 'fill empty cells of a column' },
  cast_column: { params: [['table', 'T'], ['column', 'C'], ['type', 'E:int|float|str|bool']], doc: 'convert a column to a type' },
  drop_duplicates: { params: [['table', 'T'], ['columns', 'Cs?']], doc: 'remove duplicate rows (optionally only comparing some columns)' },
  drop_rows: { params: [['table', 'T'], ['indices', 'Ns']], doc: 'remove rows by 0-based position' },
  insert_row: { params: [['table', 'T'], ['values', 'L'], ['position', 'N?']], doc: 'insert a row (values in column order) at a position (default end)' },
  limit_rows: { params: [['table', 'T'], ['n', 'N']], doc: 'keep the first n rows' },
  split_column: { params: [['table', 'T'], ['column', 'C'], ['separator', 'S'], ['into', 'Cs']], doc: 'split a text column into several new columns' },
  combine_columns: { params: [['table', 'T'], ['columns', 'Cs'], ['separator', 'S'], ['name', 'S']], doc: 'join several columns into one text column' },
  merge: {
    params: [['left', 'T'], ['right', 'T'], ['on', 'Cs?'], ['left_on', 'Cs?'], ['right_on', 'Cs?'], ['how', 'E:inner|left|right|outer?']],
    doc: 'join two tables on key columns (give `on`, or `left_on` and `right_on`)',
  },
  concat_rows: { params: [['tables', 'Ts']], doc: 'stack tables vertically (union of columns)' },
  aggregate: { params: [['table', 'T'], ['group_by', 'Cs'], ['aggregations', 'A']], doc: 'group rows and aggregate; aggregations like "sum(amount) as total" with sum|mean|min|max|count|first|last|nunique' },
  pivot: { params: [['table', 'T'], ['index', 'Cs'], ['columns', 'C'], ['values', 'C'], ['agg', 'E:sum|mean|min|max|count|first|last?']], doc: 'spread values of one column into new columns' },
  unpivot: { params: [['table', 'T'], ['id_columns', 'Cs'], ['var_name', 'S'], ['value_name', 'S']], doc: 'gather all non-id columns into name/value rows' },
};

export const AGG_FUNCS = ['sum', 'mean', 'min', 'max', 'count', 'first', 'last', 'nunique'];

export function dslReference() {
  const lines = Object.entries(OPERATIONS).map(([name, op]) => {
    const sig = op.params.map(([p, t]) => (t.endsWith('?') ? `${p}=…` : p)).join(', ');
    return `- ${name}(${sig}) — ${op.doc}`;
  });
  return [
    'Syntax: one command per line, `output_name = operation(arguments)`. Lines starting with # are comments.',
    'Table arguments are bare identifiers (input table names or earlier outputs). Strings use double quotes,',
    'lists use [ ], booleans are true/false, missing value is null. Optional arguments are given as key=value.',
    'Re-assigning an existing name (e.g. `orders = filter_rows(orders, ...)`) creates a new version of that table.',
    'Operations:',
    ...lines,
  ].join('\n');
}

// ---------------------------------------------------------------- tokenizer / parser
class DslError extends Error {
  constructor(message, line) { super(message); this.line = line; }
}

function tokenize(src, line) {
  const toks = [];
  let i = 0;
  while (i < src.length) {
    const ch = src[i];
    if (/\s/.test(ch)) { i++; continue; }
    if (ch === '#') break;
    if (ch === '"' || ch === "'") {
      let j = i + 1, s = '';
      while (j < src.length && src[j] !== ch) {
        if (src[j] === '\\' && j + 1 < src.length) { s += src[j + 1]; j += 2; continue; }
        s += src[j++];
      }
      if (j >= src.length) throw new DslError('unterminated string', line);
      toks.push({ t: 'str', v: s }); i = j + 1; continue;
    }
    const num = /^-?\d+(\.\d+)?/.exec(src.slice(i));
    if (num && (ch !== '-' || !toks.length || ['(', ',', '[', '='].includes(toks[toks.length - 1].t))) {
      toks.push({ t: 'num', v: Number(num[0]) }); i += num[0].length; continue;
    }
    const id = /^[A-Za-z_][A-Za-z0-9_]*/.exec(src.slice(i));
    if (id) { toks.push({ t: 'id', v: id[0] }); i += id[0].length; continue; }
    if ('()[],='.includes(ch)) { toks.push({ t: ch }); i++; continue; }
    throw new DslError(`unexpected character '${ch}'`, line);
  }
  return toks;
}

function parseLine(text, line) {
  const toks = tokenize(text, line);
  if (!toks.length) return null;
  let p = 0;
  const peek = () => toks[p];
  const expect = (t) => {
    const tok = toks[p];
    if (!tok || tok.t !== t) throw new DslError(`expected '${t}' but found ${tok ? `'${tok.v ?? tok.t}'` : 'end of line'}`, line);
    p++; return tok;
  };
  const value = () => {
    const tok = peek();
    if (!tok) throw new DslError('expected a value but found end of line', line);
    if (tok.t === 'str') { p++; return { kind: 'str', v: tok.v }; }
    if (tok.t === 'num') { p++; return { kind: 'num', v: tok.v }; }
    if (tok.t === 'id') {
      p++;
      if (tok.v === 'true' || tok.v === 'false') return { kind: 'bool', v: tok.v === 'true' };
      if (tok.v === 'null') return { kind: 'null', v: null };
      return { kind: 'ref', v: tok.v };
    }
    if (tok.t === '[') {
      p++;
      const items = [];
      if (peek() && peek().t === ']') { p++; return { kind: 'list', v: items }; }
      for (;;) {
        items.push(value());
        if (peek() && peek().t === ',') { p++; continue; }
        expect(']'); break;
      }
      return { kind: 'list', v: items };
    }
    throw new DslError(`unexpected '${tok.t}'`, line);
  };
  const out = expect('id').v;
  expect('=');
  const op = expect('id').v;
  expect('(');
  const args = [], kwargs = {};
  if (peek() && peek().t === ')') p++;
  else {
    for (;;) {
      if (peek() && peek().t === 'id' && toks[p + 1] && toks[p + 1].t === '=') {
        const k = toks[p].v; p += 2;
        if (k in kwargs) throw new DslError(`argument '${k}' given twice`, line);
        kwargs[k] = value();
      } else {
        if (Object.keys(kwargs).length) throw new DslError('positional argument after keyword argument', line);
        args.push(value());
      }
      if (peek() && peek().t === ',') { p++; continue; }
      expect(')'); break;
    }
  }
  if (p < toks.length) throw new DslError(`unexpected text after ')'`, line);
  return { line, out, op, args, kwargs, text: text.trim() };
}

/** Parse a script into commands. Returns {commands, errors}. */
export function parseScript(script) {
  const commands = [], errors = [];
  String(script ?? '').split('\n').forEach((text, i) => {
    try {
      const c = parseLine(text, i + 1);
      if (c) commands.push(c);
    } catch (e) {
      errors.push({ line: e.line ?? i + 1, message: e.message });
    }
  });
  return { commands, errors };
}

// Bind positional + keyword args to the parameter list of an operation.
export function bindArgs(cmd) {
  const spec = OPERATIONS[cmd.op];
  const bound = {}, problems = [];
  spec.params.forEach(([name], i) => { if (i < cmd.args.length) bound[name] = cmd.args[i]; });
  if (cmd.args.length > spec.params.length) problems.push(`${cmd.op} takes at most ${spec.params.length} arguments, got ${cmd.args.length}`);
  for (const [k, v] of Object.entries(cmd.kwargs)) {
    if (!spec.params.some(([n]) => n === k)) problems.push(`${cmd.op} has no argument '${k}'`);
    else if (k in bound) problems.push(`argument '${k}' given twice`);
    else bound[k] = v;
  }
  for (const [name, type] of spec.params) {
    if (!type.endsWith('?') && !(name in bound)) problems.push(`${cmd.op} is missing required argument '${name}'`);
  }
  return { bound, problems };
}

export const plain = (v) => (v == null ? null : v.kind === 'list' ? v.v.map(plain) : v.v);

// ---------------------------------------------------------------- tool_2: syntax / schema checker
/**
 * tool_2 evaluate: validate a script against the input tables.
 * @param {string} script
 * @param {{name:string, columns:string[]}[]} tables
 * @returns {{ok:boolean, errors:{line:number, message:string}[], outputs:string[]}}
 */
export function checkScript(script, tables) {
  const { commands, errors } = parseScript(script);
  const schemas = new Map((tables || []).map((t) => [t.name, [...t.columns]]));
  const outputs = [];
  if (!commands.length && !errors.length) errors.push({ line: 1, message: 'script is empty' });
  for (const cmd of commands) {
    const err = (message) => errors.push({ line: cmd.line, message });
    const spec = OPERATIONS[cmd.op];
    if (!spec) { err(`unknown operation '${cmd.op}'`); schemas.set(cmd.out, null); continue; }
    if (schemas.has(cmd.out) === false && /^(true|false|null)$/.test(cmd.out)) err(`'${cmd.out}' cannot be used as a table name`);
    const { bound, problems } = bindArgs(cmd);
    problems.forEach(err);
    let base = null; // schema of first table arg
    const colsOf = (ref) => schemas.get(ref);
    for (const [name, rawType] of spec.params) {
      const v = bound[name];
      if (v === undefined) continue;
      const type = rawType.replace(/\?$/, '');
      const isNull = v.kind === 'null';
      if (isNull && rawType.endsWith('?')) continue;
      const check = (cond, msg) => { if (!cond) err(`${cmd.op}: '${name}' ${msg}`); return cond; };
      if (type === 'T') {
        if (check(v.kind === 'ref', 'must be a table name')) {
          if (!schemas.has(v.v)) err(`${cmd.op}: unknown table '${v.v}'`);
          else if (base === null && name !== 'right') base = colsOf(v.v);
        }
      } else if (type === 'Ts') {
        if (check(v.kind === 'list' && v.v.length >= 2, 'must be a list of at least two table names')) {
          v.v.forEach((x) => { if (x.kind !== 'ref') err(`${cmd.op}: list items must be table names`); else if (!schemas.has(x.v)) err(`${cmd.op}: unknown table '${x.v}'`); });
        }
      } else if (type === 'C' || type === 'S') {
        check(v.kind === 'str', 'must be a quoted string');
      } else if (type === 'Cs') {
        check(v.kind === 'list' && v.v.every((x) => x.kind === 'str'), 'must be a list of quoted column names');
      } else if (type === 'N') {
        check(v.kind === 'num' && Number.isInteger(v.v), 'must be an integer');
      } else if (type === 'Ns') {
        check(v.kind === 'list' && v.v.every((x) => x.kind === 'num'), 'must be a list of integers');
      } else if (type === 'B') {
        check(v.kind === 'bool', 'must be true or false');
      } else if (type === 'V') {
        check(['str', 'num', 'bool', 'null', 'list'].includes(v.kind), 'must be a value');
      } else if (type === 'L') {
        check(v.kind === 'list', 'must be a list');
      } else if (type === 'A') {
        if (check(v.kind === 'list' && v.v.length > 0 && v.v.every((x) => x.kind === 'str'), 'must be a list of strings like "sum(amount) as total"')) {
          v.v.forEach((x) => { if (!parseAgg(x.v)) err(`${cmd.op}: cannot read aggregation "${x.v}" (use e.g. "sum(amount) as total" with ${AGG_FUNCS.join('|')})`); });
        }
      } else if (type.startsWith('E:')) {
        const opts = type.slice(2).split('|');
        check(v.kind === 'str' && opts.includes(v.v), `must be one of ${opts.join(', ')}`);
      }
    }
    // column existence checks (only when the schema is known)
    const out = computeSchema(cmd, bound, colsOf, base, err);
    schemas.set(cmd.out, out);
    outputs.push(cmd.out);
  }
  errors.sort((a, b) => a.line - b.line);
  return { ok: errors.length === 0, errors, outputs };
}

export function parseAgg(s) {
  const m = /^\s*([a-z]+)\s*\(\s*(\*|[^)]*?)\s*\)\s*(?:as\s+(.+?))?\s*$/i.exec(s);
  if (!m || !AGG_FUNCS.includes(m[1].toLowerCase())) return null;
  const fn = m[1].toLowerCase();
  const col = m[2] === '*' ? null : m[2].replace(/^["'`]|["'`]$/g, '');
  if (col === null && fn !== 'count') return null;
  return { fn, column: col, name: m[3] ? m[3].replace(/^["'`]|["'`]$/g, '') : `${fn}_${col ?? 'rows'}` };
}

function computeSchema(cmd, b, colsOf, base, err) {
  const P = (k) => (b[k] ? plain(b[k]) : undefined);
  const has = (cols, c, where = 'table') => {
    if (cols && typeof c === 'string' && !cols.includes(c)) err(`${cmd.op}: column "${c}" not found in ${where} (columns: ${cols.join(', ')})`);
  };
  const hasAll = (cols, list, where) => Array.isArray(list) && list.forEach((c) => has(cols, c, where));
  const tname = b.table?.v ?? b.left?.v;
  const where = tname ? `'${tname}'` : 'table';
  if (base === undefined) base = null;
  const cols = base ? [...base] : null;
  switch (cmd.op) {
    case 'select_columns': hasAll(cols, P('columns'), where); return cols ? P('columns') ?? cols : null;
    case 'drop_columns': hasAll(cols, P('columns'), where); return cols ? cols.filter((c) => !(P('columns') || []).includes(c)) : null;
    case 'rename_column': has(cols, P('column'), where); return cols ? cols.map((c) => (c === P('column') ? P('new_name') : c)) : null;
    case 'reorder_columns': { hasAll(cols, P('columns'), where); if (!cols) return null; const f = P('columns') || []; return [...f, ...cols.filter((c) => !f.includes(c))]; }
    case 'move_column': { has(cols, P('column'), where); if (!cols) return null; const r = cols.filter((c) => c !== P('column')); r.splice(Math.max(0, Math.min(P('position') ?? 0, r.length)), 0, P('column')); return r; }
    case 'filter_rows': {
      has(cols, P('column'), where);
      const op = P('operator'), v = b.value;
      if (['in', 'not_in'].includes(op) && v && v.kind !== 'list') err(`filter_rows: operator '${op}' needs a list value`);
      if (!['is_null', 'not_null'].includes(op) && !v) err(`filter_rows: operator '${op}' needs a value`);
      return cols;
    }
    case 'sort_rows': hasAll(cols, P('columns'), where); return cols;
    case 'derive_column': {
      const expr = P('expression') || '';
      const refs = [...expr.matchAll(/\{([^}]+)\}/g)].map((m) => m[1]);
      refs.forEach((c) => has(cols, c, where));
      if (/__|\bimport\b|\blambda\b|\bopen\s*\(|\beval\b|\bexec\b/.test(expr)) err('derive_column: expression contains forbidden code');
      return cols ? (cols.includes(P('name')) ? cols : [...cols, P('name')]) : null;
    }
    case 'replace_values': case 'fill_missing': case 'cast_column': has(cols, P('column'), where); return cols;
    case 'drop_duplicates': hasAll(cols, P('columns'), where); return cols;
    case 'drop_rows': case 'limit_rows': return cols;
    case 'insert_row': if (cols && Array.isArray(P('values')) && P('values').length !== cols.length) err(`insert_row: ${P('values').length} values given but ${where} has ${cols.length} columns`); return cols;
    case 'split_column': has(cols, P('column'), where); return cols ? [...cols, ...(P('into') || []).filter((c) => !cols.includes(c))] : null;
    case 'combine_columns': hasAll(cols, P('columns'), where); return cols ? [...cols, P('name')] : null;
    case 'merge': {
      const L = b.left?.kind === 'ref' ? colsOf(b.left.v) : null;
      const R = b.right?.kind === 'ref' ? colsOf(b.right.v) : null;
      const on = P('on'), lo = P('left_on'), ro = P('right_on');
      if (!on && !(lo && ro)) err('merge: give `on=[...]` or both `left_on=[...]` and `right_on=[...]`');
      if (on && (lo || ro)) err('merge: use either `on` or `left_on`/`right_on`, not both');
      if (lo && ro && lo.length !== ro.length) err('merge: left_on and right_on must have the same length');
      hasAll(L, on || lo, `'${b.left?.v}'`); hasAll(R, on || ro, `'${b.right?.v}'`);
      if (!L || !R) return null;
      const keys = on || [];
      const res = [...L];
      for (const c of R) {
        if (keys.includes(c)) continue;
        res.push(L.includes(c) ? `${c}_right` : c);
      }
      return res;
    }
    case 'concat_rows': {
      const lists = (b.tables?.v || []).map((x) => colsOf(x.v));
      if (lists.some((l) => !l)) return null;
      const res = [];
      lists.flat().forEach((c) => { if (!res.includes(c)) res.push(c); });
      return res;
    }
    case 'aggregate': {
      hasAll(cols, P('group_by'), where);
      const aggs = (P('aggregations') || []).map(parseAgg).filter(Boolean);
      aggs.forEach((a) => a.column && has(cols, a.column, where));
      return [...(P('group_by') || []), ...aggs.map((a) => a.name)];
    }
    case 'pivot': hasAll(cols, P('index'), where); has(cols, P('columns'), where); has(cols, P('values'), where); return null;
    case 'unpivot': hasAll(cols, P('id_columns'), where); return [...(P('id_columns') || []), P('var_name'), P('value_name')];
    default: return null;
  }
}

// ---------------------------------------------------------------- tool_3: rule-based DSL → natural language
const q = (s) => `"${s}"`;
const list = (xs) => {
  const a = (xs || []).map((x) => (typeof x === 'string' ? q(x) : String(x)));
  return a.length <= 1 ? a.join('') : `${a.slice(0, -1).join(', ')} and ${a[a.length - 1]}`;
};
const val = (v) => (v === null || v === undefined ? 'empty' : Array.isArray(v) ? `[${v.map(val).join(', ')}]` : typeof v === 'string' ? q(v) : String(v));
const OPWORD = { '==': 'equals', '!=': 'does not equal', '>': 'is greater than', '>=': 'is at least', '<': 'is less than', '<=': 'is at most', contains: 'contains', startswith: 'starts with', endswith: 'ends with', in: 'is one of', not_in: 'is not one of', is_null: 'is empty', not_null: 'is not empty' };

const TEMPLATES = {
  select_columns: (a) => `Keep only the columns ${list(a.columns)} of ${a.table}`,
  drop_columns: (a) => `Remove the columns ${list(a.columns)} from ${a.table}`,
  rename_column: (a) => `Rename column ${q(a.column)} of ${a.table} to ${q(a.new_name)}`,
  reorder_columns: (a) => `Reorder the columns of ${a.table} so that ${list(a.columns)} come first`,
  move_column: (a) => `Move column ${q(a.column)} of ${a.table} to position ${a.position + 1}`,
  filter_rows: (a) => `Keep the rows of ${a.table} where ${q(a.column)} ${OPWORD[a.operator] ?? a.operator}${['is_null', 'not_null'].includes(a.operator) ? '' : ` ${val(a.value)}`}`,
  sort_rows: (a) => `Sort the rows of ${a.table} by ${list(a.columns)} in ${a.descending ? 'descending' : 'ascending'} order`,
  derive_column: (a) => `Add a column ${q(a.name)} to ${a.table} computed as ${a.expression.replace(/\{([^}]+)\}/g, '"$1"')}`,
  replace_values: (a) => `In ${a.table}, replace ${val(a.old)} with ${val(a.new)} in column ${q(a.column)}`,
  fill_missing: (a) => `Fill empty cells of column ${q(a.column)} in ${a.table} with ${val(a.value)}`,
  cast_column: (a) => `Convert column ${q(a.column)} of ${a.table} to ${({ int: 'whole numbers', float: 'decimal numbers', str: 'text', bool: 'true/false values' })[a.type] ?? a.type}`,
  drop_duplicates: (a) => `Remove duplicate rows from ${a.table}${a.columns?.length ? ` comparing only ${list(a.columns)}` : ''}`,
  drop_rows: (a) => `Delete row${a.indices.length > 1 ? 's' : ''} ${a.indices.map((i) => i + 1).join(', ')} of ${a.table}`,
  insert_row: (a) => `Insert the row ${val(a.values)} into ${a.table}${a.position != null ? ` at position ${a.position + 1}` : ' at the end'}`,
  limit_rows: (a) => `Keep only the first ${a.n} rows of ${a.table}`,
  split_column: (a) => `Split column ${q(a.column)} of ${a.table} at ${q(a.separator)} into ${list(a.into)}`,
  combine_columns: (a) => `Combine the columns ${list(a.columns)} of ${a.table} with separator ${q(a.separator)} into a new column ${q(a.name)}`,
  merge: (a) => {
    const how = { inner: 'keeping only matching rows', left: `keeping all rows of ${a.left}`, right: `keeping all rows of ${a.right}`, outer: 'keeping all rows of both' }[a.how || 'inner'];
    const keys = a.on ? `on ${list(a.on)}` : `matching ${list(a.left_on)} of ${a.left} with ${list(a.right_on)} of ${a.right}`;
    return `Join ${a.left} with ${a.right} ${keys}, ${how}`;
  },
  concat_rows: (a) => `Stack the rows of ${list(a.tables).replace(/"/g, '')} into one table`,
  aggregate: (a) => {
    const aggs = a.aggregations.map(parseAgg).filter(Boolean).map((g) => `${g.fn === 'count' && !g.column ? 'the number of rows' : `the ${({ sum: 'sum', mean: 'average', min: 'minimum', max: 'maximum', count: 'count', first: 'first value', last: 'last value', nunique: 'number of distinct values' })[g.fn]} of "${g.column}"`} as "${g.name}"`);
    return `Group ${a.table} ${a.group_by.length ? `by ${list(a.group_by)}` : 'as a whole'} and compute ${aggs.join(', ')}`;
  },
  pivot: (a) => `Pivot ${a.table}: one row per ${list(a.index)}, one column per value of ${q(a.columns)}, filled with the ${a.agg || 'sum'} of ${q(a.values)}`,
  unpivot: (a) => `Unpivot ${a.table}: keep ${list(a.id_columns)} and turn the other columns into ${q(a.var_name)} / ${q(a.value_name)} pairs`,
};

/**
 * tool_3 translate: script → numbered natural-language steps.
 * @returns {{steps:{text:string, line:number, status:'original'}[]}}
 */
export function explainScript(script) {
  const { commands, errors } = parseScript(script);
  const steps = [];
  const errLines = new Map(errors.map((e) => [e.line, e]));
  const lines = String(script ?? '').split('\n');
  const cmdByLine = new Map(commands.map((c) => [c.line, c]));
  lines.forEach((raw, i) => {
    const line = i + 1;
    const cmd = cmdByLine.get(line);
    if (cmd) {
      let text;
      try {
        const spec = OPERATIONS[cmd.op];
        if (!spec) throw new Error('unknown');
        const { bound } = bindArgs(cmd);
        const a = Object.fromEntries(Object.entries(bound).map(([k, v]) => [k, plain(v)]));
        text = TEMPLATES[cmd.op](a);
        const firstTable = a.table ?? a.left;
        text += cmd.out === firstTable ? ` (updates ${cmd.out}).` : `, saving the result as ${cmd.out}.`;
      } catch {
        text = `(Unrecognized command: ${cmd.text})`;
      }
      steps.push({ text, line, status: 'original' });
    } else if (errLines.has(line)) {
      steps.push({ text: `(Could not read line ${line}: ${raw.trim()})`, line, status: 'original' });
    }
  });
  return { steps };
}
