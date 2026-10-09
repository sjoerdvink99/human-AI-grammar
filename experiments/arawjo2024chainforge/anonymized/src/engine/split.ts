/** P12 [tool extract]: r7 records + r64 split spec → r65 piece records */
import type { ResponseRecord, SplitSpec } from '../types';

export function splitText(text: string, spec: SplitSpec): string[] {
  let parts: string[];
  switch (spec.mode) {
    case 'lines':
      parts = text.split(/\r?\n/);
      break;
    case 'list_items':
      parts = text
        .split(/\r?\n/)
        .filter((l) => /^\s*([-*•]|\d+[.)])\s+/.test(l))
        .map((l) => l.replace(/^\s*([-*•]|\d+[.)])\s+/, ''));
      break;
    case 'sentences':
      parts = text.match(/[^.!?]+[.!?]+(\s|$)|[^.!?]+$/g) ?? [];
      break;
    case 'code_blocks':
      parts = [...text.matchAll(/```[\w-]*\n([\s\S]*?)```/g)].map((m) => m[1]);
      break;
    case 'regex': {
      let re: RegExp;
      try {
        re = new RegExp(spec.pattern || '\\n', 'g');
      } catch {
        return [];
      }
      parts = text.split(re);
      break;
    }
  }
  return parts.map((p) => p.trim()).filter((p) => p !== '');
}

export function splitRecords(records: ResponseRecord[], spec: SplitSpec, nodeId: string): ResponseRecord[] {
  const out: ResponseRecord[] = [];
  for (const r of records) {
    if (r.error) continue;
    splitText(r.response, spec).forEach((piece, i) =>
      out.push({
        ...r,
        id: `${r.id}#${i}`,
        sourceNode: nodeId,
        response: piece,
        metavars: { ...r.metavars, split_index: String(i + 1) },
      }),
    );
  }
  return out;
}
