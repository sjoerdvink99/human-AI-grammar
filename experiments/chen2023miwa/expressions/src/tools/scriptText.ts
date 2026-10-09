// Renders the script AST as a small readable DSL, one line per statement.
import type { Script, Stmt } from '../types';

export interface ScriptLine {
  stmtId: string;
  depth: number;
  text: string;
}

const q = (s: string) => JSON.stringify(s);

function line(s: Stmt): string {
  switch (s.kind) {
    case 'goto':
      return `go to ${q(s.url)}`;
    case 'enter':
      return s.column ? `enter row[${q(s.column)}] into ${q(s.selector)}` : `enter ${q(s.literal ?? '')} into ${q(s.selector)}`;
    case 'click':
      return `click ${q(s.selector)}`;
    case 'submit':
      return `submit ${q(s.selector)}`;
    case 'scrape': {
      const target = s.selector ? q(s.selector) : 'element';
      const ex = s.example ? `  # e.g. ${q(s.example.length > 40 ? s.example.slice(0, 40) + '…' : s.example)}` : '';
      return `scrape ${s.attr === 'href' ? 'link' : 'text'} of ${target} as ${s.field}${ex}`;
    }
    case 'forEachRow':
      return `for each row in input_data:`;
    case 'forEachElement':
      return `for each element in ${q(s.collection)}:`;
    case 'paginate':
      return `for each page (next ${q(s.next)}, max ${s.maxPages}):`;
  }
}

export function scriptLines(script: Script, depth = 0): ScriptLine[] {
  const out: ScriptLine[] = [];
  for (const s of script) {
    out.push({ stmtId: s.id, depth, text: line(s) });
    if ('body' in s) out.push(...scriptLines(s.body, depth + 1));
  }
  return out;
}

export function scriptToText(script: Script): string {
  return scriptLines(script)
    .map((l) => '  '.repeat(l.depth) + l.text)
    .join('\n');
}
