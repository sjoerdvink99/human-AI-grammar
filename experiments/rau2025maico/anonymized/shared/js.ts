// Small JavaScript parsing helpers shared by the tool steps.
import * as acorn from 'acorn';

export type Node = acorn.Node & Record<string, any>;

export function parseProgram(code: string): Node {
  return acorn.parse(code, { ecmaVersion: 'latest', sourceType: 'script' }) as Node;
}

export function tryParse(code: string): { ast?: Node; error?: string } {
  try {
    return { ast: parseProgram(code) };
  } catch (e) {
    return { error: (e as Error).message };
  }
}

export function tokenize(code: string): string[] {
  const out: string[] = [];
  try {
    for (const t of acorn.tokenizer(code, { ecmaVersion: "latest" }) as Iterable<acorn.Token & { value?: unknown }>) {
      const label = t.type.label;
      out.push(t.value !== undefined && label !== 'string' && label !== 'num' ? String(t.value) : label);
    }
  } catch {
    // fall back to a crude split if the code does not tokenize
    return code.split(/\s+|\b/).filter(Boolean);
  }
  return out;
}

/** The entry point: the first top-level function declaration (or const f = function / arrow). */
export function entryName(code: string): string | undefined {
  const { ast } = tryParse(code);
  if (!ast) return undefined;
  const fn = findEntry(ast);
  return fn?.name;
}

export function findEntry(ast: Node): { name: string; fn: Node } | undefined {
  for (const stmt of ast.body as Node[]) {
    if (stmt.type === 'FunctionDeclaration' && stmt.id) return { name: stmt.id.name, fn: stmt };
    if (stmt.type === 'VariableDeclaration') {
      for (const d of stmt.declarations as Node[]) {
        if (d.id?.type === 'Identifier' && d.init && /Function|Arrow/.test(d.init.type)) {
          return { name: d.id.name, fn: d.init };
        }
      }
    }
  }
  return undefined;
}

/** Top-level statements of the entry function body, with source ranges. */
export function entryBody(code: string): { header: string; footer: string; stmts: { start: number; end: number; text: string }[] } | undefined {
  const { ast } = tryParse(code);
  if (!ast) return undefined;
  const entry = findEntry(ast);
  if (!entry || entry.fn.body?.type !== 'BlockStatement') return undefined;
  const body = entry.fn.body as Node;
  const stmts = (body.body as Node[]).map((s) => ({ start: s.start, end: s.end, text: code.slice(s.start, s.end) }));
  return { header: code.slice(0, body.start + 1), footer: code.slice(body.end - 1), stmts };
}

export const normalizeStatement = (s: string) => s.replace(/\s+/g, ' ').replace(/;\s*$/, '').trim();
