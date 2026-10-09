// tool_2 modify — apply a human-specified fix (r19) to the spec: r5_n → r5_{n+1}. Deterministic.
import type { Fix, VegaLiteSpec } from '../../shared/types';

const UNSAFE = new Set(['__proto__', 'prototype', 'constructor']);

function splitPath(path: string): string[] {
  const parts = path.split('.').map((p) => p.trim()).filter(Boolean);
  if (!parts.length) throw new Error('Fix path is empty');
  if (parts.some((p) => UNSAFE.has(p))) throw new Error('Fix path is not allowed');
  if (parts[0] === 'data') throw new Error('The data source cannot be modified through a fix');
  return parts;
}

function getAt(obj: any, parts: string[]) {
  return parts.reduce((o, k) => (o == null ? undefined : o[k]), obj);
}

function setAt(obj: any, parts: string[], value: unknown) {
  let o = obj;
  for (const k of parts.slice(0, -1)) {
    if (typeof o[k] !== 'object' || o[k] === null) o[k] = {};
    o = o[k];
  }
  if (value === undefined) delete o[parts[parts.length - 1]];
  else o[parts[parts.length - 1]] = value;
}

export function applyFix(spec: VegaLiteSpec, fix: Fix): VegaLiteSpec {
  const next = structuredClone(spec);
  const parts = splitPath(fix.path);
  switch (fix.op) {
    case 'set':
      if (fix.value === undefined) throw new Error('A "set" fix needs a value');
      setAt(next, parts, structuredClone(fix.value));
      break;
    case 'remove':
      setAt(next, parts, undefined);
      break;
    case 'swap': {
      if (typeof fix.value !== 'string') throw new Error('A "swap" fix needs the other path as value');
      const other = splitPath(fix.value);
      const a = getAt(next, parts);
      const b = getAt(next, other);
      setAt(next, parts, b);
      setAt(next, other, a);
      break;
    }
    default:
      throw new Error(`Unknown fix op ${(fix as Fix).op}`);
  }
  return next;
}
