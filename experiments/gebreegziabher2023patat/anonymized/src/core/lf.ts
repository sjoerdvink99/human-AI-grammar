// Labeling-function DSL (the `formal` medium of r5, r6, r10, r15, r17–r19).
//
//   lf    := 'when' expr '->' label
//   expr  := and ('or' and)*
//   and   := unary ('and' unary)*
//   unary := 'not' unary | '(' expr ')' | call
//   call  := ('word' | 'contains' | 'regex') '(' "string" ')'
//   label := identifier | "string"
//
// word("x")     matches x as a whole word/phrase, case-insensitive
// contains("x") matches x anywhere, case-insensitive
// regex("x")    JavaScript regular expression, case-insensitive

export type Expr =
  | { type: 'call'; fn: 'word' | 'contains' | 'regex'; arg: string; re: RegExp }
  | { type: 'not'; e: Expr }
  | { type: 'and' | 'or'; l: Expr; r: Expr };

export interface ParsedLF {
  expr: Expr;
  label: string;
}

export class LFSyntaxError extends Error {
  constructor(message: string, public pos: number) {
    super(message);
  }
}

type Tok = { t: 'id' | 'str' | 'sym'; v: string; pos: number };

function tokenize(src: string): Tok[] {
  const toks: Tok[] = [];
  let i = 0;
  while (i < src.length) {
    const c = src[i];
    if (/\s/.test(c)) { i++; continue; }
    if (c === '-' && src[i + 1] === '>') { toks.push({ t: 'sym', v: '->', pos: i }); i += 2; continue; }
    if (c === '(' || c === ')') { toks.push({ t: 'sym', v: c, pos: i }); i++; continue; }
    if (c === '"') {
      let j = i + 1;
      let s = '';
      while (j < src.length && src[j] !== '"') {
        if (src[j] === '\\' && j + 1 < src.length) { s += src[j + 1] === '"' || src[j + 1] === '\\' ? src[j + 1] : src[j] + src[j + 1]; j += 2; continue; }
        s += src[j++];
      }
      if (j >= src.length) throw new LFSyntaxError('Unterminated string', i);
      toks.push({ t: 'str', v: s, pos: i });
      i = j + 1;
      continue;
    }
    const m = /^[A-Za-z0-9_\-]+/.exec(src.slice(i));
    if (m && !(m[0].startsWith('-') && src[i + 1] === '>')) {
      toks.push({ t: 'id', v: m[0], pos: i });
      i += m[0].length;
      continue;
    }
    throw new LFSyntaxError(`Unexpected character '${c}'`, i);
  }
  return toks;
}

export function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function buildRegex(fn: 'word' | 'contains' | 'regex', arg: string, pos: number): RegExp {
  if (!arg) throw new LFSyntaxError(`${fn}() needs a non-empty string`, pos);
  try {
    if (fn === 'regex') return new RegExp(arg, 'gi');
    const body = escapeRegex(arg).replace(/\s+/g, '\\s+');
    return fn === 'word' ? new RegExp(`(?<![\\p{L}\\p{N}])${body}(?![\\p{L}\\p{N}])`, 'giu') : new RegExp(body, 'gi');
  } catch (e) {
    throw new LFSyntaxError(`Invalid regex: ${(e as Error).message}`, pos);
  }
}

export function parseLF(src: string): ParsedLF {
  const toks = tokenize(src);
  let k = 0;
  const peek = () => toks[k];
  const eat = (v?: string): Tok => {
    const t = toks[k];
    if (!t) throw new LFSyntaxError(v ? `Expected '${v}' at end` : 'Unexpected end', src.length);
    if (v && t.v !== v) throw new LFSyntaxError(`Expected '${v}' but found '${t.v}'`, t.pos);
    k++;
    return t;
  };
  const expr = (): Expr => {
    let l = and();
    while (peek()?.t === 'id' && peek().v.toLowerCase() === 'or') { eat(); l = { type: 'or', l, r: and() }; }
    return l;
  };
  const and = (): Expr => {
    let l = unary();
    while (peek()?.t === 'id' && peek().v.toLowerCase() === 'and') { eat(); l = { type: 'and', l, r: unary() }; }
    return l;
  };
  const unary = (): Expr => {
    const t = peek();
    if (!t) throw new LFSyntaxError('Expected a condition', src.length);
    if (t.t === 'id' && t.v.toLowerCase() === 'not') { eat(); return { type: 'not', e: unary() }; }
    if (t.v === '(') { eat('('); const e = expr(); eat(')'); return e; }
    if (t.t === 'id' && ['word', 'contains', 'regex'].includes(t.v.toLowerCase())) {
      eat();
      eat('(');
      const s = eat();
      if (s.t !== 'str') throw new LFSyntaxError('Expected a "quoted string"', s.pos);
      eat(')');
      const fn = t.v.toLowerCase() as 'word' | 'contains' | 'regex';
      return { type: 'call', fn, arg: s.v, re: buildRegex(fn, s.v, s.pos) };
    }
    throw new LFSyntaxError(`Expected word(), contains(), regex(), not or '(' but found '${t.v}'`, t.pos);
  };
  const w = eat();
  if (w.t !== 'id' || w.v.toLowerCase() !== 'when') throw new LFSyntaxError("LF must start with 'when'", w.pos);
  const e = expr();
  eat('->');
  const lab = eat();
  if (lab.t === 'sym') throw new LFSyntaxError('Expected a label after ->', lab.pos);
  if (k < toks.length) throw new LFSyntaxError(`Unexpected '${toks[k].v}'`, toks[k].pos);
  return { expr: e, label: lab.v };
}

export interface EvalResult {
  fires: boolean;
  spans: Array<[number, number]>;
}

function evalExpr(e: Expr, text: string): EvalResult {
  switch (e.type) {
    case 'call': {
      e.re.lastIndex = 0;
      const spans: Array<[number, number]> = [];
      let m: RegExpExecArray | null;
      while ((m = e.re.exec(text))) {
        if (m[0].length === 0) { e.re.lastIndex++; continue; }
        spans.push([m.index, m.index + m[0].length]);
      }
      return { fires: spans.length > 0, spans };
    }
    case 'not': {
      const r = evalExpr(e.e, text);
      return { fires: !r.fires, spans: [] };
    }
    case 'and': {
      const l = evalExpr(e.l, text);
      if (!l.fires) return { fires: false, spans: [] };
      const r = evalExpr(e.r, text);
      return r.fires ? { fires: true, spans: [...l.spans, ...r.spans] } : { fires: false, spans: [] };
    }
    case 'or': {
      const l = evalExpr(e.l, text);
      const r = evalExpr(e.r, text);
      return { fires: l.fires || r.fires, spans: [...l.spans, ...r.spans] };
    }
  }
}

const cache = new Map<string, ParsedLF | LFSyntaxError>();

/** Parse with memoisation; returns an error object instead of throwing. */
export function compileLF(code: string): ParsedLF | LFSyntaxError {
  let c = cache.get(code);
  if (!c) {
    try { c = parseLF(code); } catch (e) { c = e instanceof LFSyntaxError ? e : new LFSyntaxError(String(e), 0); }
    if (cache.size > 5000) cache.clear();
    cache.set(code, c);
  }
  return c;
}

export function applyLF(code: string, text: string): { label: string; spans: Array<[number, number]> } | null {
  const p = compileLF(code);
  if (p instanceof LFSyntaxError) return null;
  const r = evalExpr(p.expr, text);
  return r.fires ? { label: p.label, spans: r.spans } : null;
}

export function lfLabel(code: string): string | null {
  const p = compileLF(code);
  return p instanceof LFSyntaxError ? null : p.label;
}

export function quote(s: string): string {
  return `"${s.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
}

export function formatLabel(label: string): string {
  return /^[A-Za-z0-9_\-]+$/.test(label) && !label.startsWith('-') ? label : quote(label);
}

/** Rewrite the label of an LF (used by the schema edit, r17). */
export function relabelLF(code: string, newLabel: string): string {
  const idx = code.lastIndexOf('->');
  return `${code.slice(0, idx).trimEnd()} -> ${formatLabel(newLabel)}`;
}
