import type { Cell, CellFeatures } from '../../shared/types';

// [tool extract]: notebook_1 -> cell_features_1*
// A lightweight, deterministic Python analyzer: defined / used identifiers, imports and calls per code cell.

const KEYWORDS = new Set(
  (
    'False None True and as assert async await break class continue def del elif else except finally for from global if import in is lambda nonlocal not or pass raise return try while with yield match case self'
  ).split(' '),
);
const BUILTINS = new Set(
  (
    'print len range list dict set tuple str int float bool type isinstance enumerate zip map filter sorted sum min max abs round open super object any all iter next reversed getattr setattr hasattr id input format repr vars dir slice Exception ValueError KeyError TypeError'
  ).split(' '),
);

interface Token {
  kind: 'name' | 'op' | 'other';
  text: string;
}

/** Removes comments and string literals (keeping f-string braces content is not needed for our purposes). */
export function stripStringsAndComments(src: string): string {
  let out = '';
  let i = 0;
  while (i < src.length) {
    const ch = src[i];
    if (ch === '#') {
      while (i < src.length && src[i] !== '\n') i++;
      continue;
    }
    if (ch === '"' || ch === "'") {
      const triple = src.slice(i, i + 3) === ch.repeat(3);
      const q = triple ? ch.repeat(3) : ch;
      i += q.length;
      while (i < src.length && src.slice(i, i + q.length) !== q) {
        if (src[i] === '\\') i++;
        if (!triple && src[i] === '\n') break;
        i++;
      }
      i += q.length;
      out += ' "" ';
      continue;
    }
    out += ch;
    i++;
  }
  return out;
}

function tokenize(line: string): Token[] {
  const tokens: Token[] = [];
  const re = /([A-Za-z_][A-Za-z0-9_]*)|(==|!=|<=|>=|\+=|-=|\*=|\/=|\/\/=|%=|\*\*=|->|:=|[()[\]{}.,:=;@*+\-/%<>|&^~"])|(\S)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(line))) {
    if (m[1]) tokens.push({ kind: 'name', text: m[1] });
    else if (m[2]) tokens.push({ kind: 'op', text: m[2] });
    else tokens.push({ kind: 'other', text: m[3] });
  }
  return tokens;
}

/** Joins physical lines into logical lines (bracket continuation and backslashes). */
function logicalLines(src: string): string[] {
  const lines: string[] = [];
  let buf = '';
  let depth = 0;
  for (const raw of src.split('\n')) {
    buf += (buf ? ' ' : '') + raw.replace(/\\\s*$/, '');
    for (const ch of raw) {
      if ('([{'.includes(ch)) depth++;
      else if (')]}'.includes(ch)) depth = Math.max(0, depth - 1);
    }
    if (depth === 0 && !/\\\s*$/.test(raw)) {
      if (buf.trim()) lines.push(buf.trim());
      buf = '';
    }
  }
  if (buf.trim()) lines.push(buf.trim());
  return lines;
}

const isUserName = (n: string) => !KEYWORDS.has(n) && !BUILTINS.has(n);

export function analyzeCode(source: string): Omit<CellFeatures, 'cellId' | 'index'> {
  const defined = new Set<string>();
  const used = new Set<string>();
  const imports = new Set<string>();
  const calls = new Set<string>();
  const clean = stripStringsAndComments(source);

  for (const line of logicalLines(clean)) {
    if (line.startsWith('%') || line.startsWith('!')) continue; // magics / shell
    const toks = tokenize(line);
    if (!toks.length) continue;

    // imports
    const imp = /^import\s+(.+)$/.exec(line);
    const fromImp = /^from\s+([\w.]+)\s+import\s+\(?(.+?)\)?$/.exec(line);
    if (imp) {
      for (const part of imp[1].split(',')) {
        const [mod, alias] = part.trim().split(/\s+as\s+/);
        imports.add(mod.trim());
        defined.add((alias ?? mod.split('.')[0]).trim());
      }
      continue;
    }
    if (fromImp) {
      imports.add(fromImp[1]);
      for (const part of fromImp[2].split(',')) {
        const [name, alias] = part.trim().split(/\s+as\s+/);
        if (name && name !== '*') defined.add((alias ?? name).trim());
      }
      continue;
    }

    // def / class
    const defm = /^(?:async\s+)?(def|class)\s+([A-Za-z_]\w*)/.exec(line);
    if (defm) defined.add(defm[2]);

    // for targets / with-as targets / walrus
    const form = /^(?:async\s+)?for\s+(.+?)\s+in\s/.exec(line);
    if (form) form[1].split(/[,()\s]+/).filter(Boolean).forEach((n) => isUserName(n) && defined.add(n));
    for (const m of line.matchAll(/\bas\s+([A-Za-z_]\w*)/g)) defined.add(m[1]);
    for (const m of line.matchAll(/([A-Za-z_]\w*)\s*:=/g)) defined.add(m[1]);

    // assignment targets: find top-level '=' (or augmented)
    let depth = 0;
    let assignIdx = -1;
    let augmented = false;
    toks.forEach((t, i) => {
      if (t.kind === 'op' && '([{'.includes(t.text)) depth++;
      else if (t.kind === 'op' && ')]}'.includes(t.text)) depth--;
      else if (depth === 0 && t.kind === 'op' && assignIdx < 0) {
        if (t.text === '=') assignIdx = i;
        else if (/^(\+|-|\*|\/|\/\/|%|\*\*)=$/.test(t.text)) {
          assignIdx = i;
          augmented = true;
        }
      }
    });
    const targetEnd = assignIdx >= 0 && !defm ? assignIdx : 0;
    if (targetEnd > 0) {
      // Each comma-separated target: the base name is defined (df['x'] = ... also redefines df).
      let expectBase = true;
      let d = 0;
      for (let i = 0; i < targetEnd; i++) {
        const t = toks[i];
        if (t.kind === 'op' && '([{'.includes(t.text)) d++;
        if (t.kind === 'op' && ')]}'.includes(t.text)) d--;
        if (t.kind === 'op' && t.text === ',' && d === 0) expectBase = true;
        else if (t.kind === 'name' && expectBase && isUserName(t.text)) {
          defined.add(t.text);
          const next = toks[i + 1];
          const subscripted = next && (next.text === '[' || next.text === '.');
          if (augmented || subscripted) used.add(t.text);
          expectBase = false;
        } else if (t.kind === 'name' && !expectBase && d > 0 && isUserName(t.text) && toks[i - 1]?.text !== '.') {
          used.add(t.text); // index expressions inside targets
        }
      }
    }

    // uses: names in the value part (and everything for statements without assignment)
    let pd = 0;
    for (let i = targetEnd > 0 ? targetEnd + 1 : 0; i < toks.length; i++) {
      const t = toks[i];
      if (t.kind === 'op' && '([{'.includes(t.text)) pd++;
      if (t.kind === 'op' && ')]}'.includes(t.text)) pd--;
      if (t.kind !== 'name') continue;
      const prev = toks[i - 1];
      const next = toks[i + 1];
      if (next?.text === '(') calls.add(prev?.text === '.' ? `.${t.text}` : t.text);
      if (prev?.text === '.') continue; // attribute
      if (pd > 0 && next?.text === '=') continue; // keyword argument
      if (defm && i <= 1) continue;
      if (!isUserName(t.text)) continue;
      if (form && defined.has(t.text) && i < toks.findIndex((x) => x.text === 'in')) continue;
      used.add(t.text);
    }
  }
  return {
    defined: [...defined],
    used: [...used],
    imports: [...imports],
    calls: [...calls],
  };
}

export function extractCellFeatures(cells: Cell[]): CellFeatures[] {
  return cells.map((cell, index) =>
    cell.type === 'code'
      ? { cellId: cell.id, index, ...analyzeCode(cell.source) }
      : { cellId: cell.id, index, defined: [], used: [], imports: [], calls: [] },
  );
}
