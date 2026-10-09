// P2 [tool extract] r3_2 -> r4: one row of static code features per variant.
import * as walk from 'acorn-walk';
import type { FeatureRow, Variant } from './types.ts';
import { tokenize, tryParse, type Node } from './js.ts';

export function extractFeatures(variants: Variant[]): FeatureRow[] {
  return variants.map((v) => featuresOf(v));
}

export function featuresOf(v: Variant): FeatureRow {
  const loc = v.code.split('\n').filter((l) => l.trim()).length;
  const row: FeatureRow = { id: v.id, loc, statements: 0, complexity: 1, tokens: tokenize(v.code).length, loops: 0, usesRegex: false, calls: [] };
  const { ast } = tryParse(v.code);
  if (!ast) return row;
  const calls = new Set<string>();
  walk.full(ast as any, (n: any) => {
    const node = n as Node;
    if (/Statement$|Declaration$/.test(node.type) && node.type !== 'BlockStatement') row.statements++;
    switch (node.type) {
      case 'IfStatement':
      case 'ConditionalExpression':
      case 'CatchClause':
        row.complexity++;
        break;
      case 'SwitchCase':
        if (node.test) row.complexity++;
        break;
      case 'LogicalExpression':
        row.complexity++;
        break;
      case 'ForStatement':
      case 'ForInStatement':
      case 'ForOfStatement':
      case 'WhileStatement':
      case 'DoWhileStatement':
        row.complexity++;
        row.loops++;
        break;
      case 'Literal':
        if (node.regex) row.usesRegex = true;
        break;
      case 'NewExpression':
        if (node.callee?.name === 'RegExp') row.usesRegex = true;
        break;
      case 'CallExpression': {
        const c = node.callee;
        const name = c.type === 'MemberExpression' && !c.computed ? c.property.name : c.type === 'Identifier' ? c.name : undefined;
        if (name) calls.add(name);
        if (['map', 'filter', 'reduce', 'forEach'].includes(name)) row.loops++;
        break;
      }
    }
  });
  row.calls = [...calls].sort();
  return row;
}
