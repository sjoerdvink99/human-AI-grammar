// tool_3: slices, prevalence, and detail extraction.
import type { Concept, Doc, Matches, PrevalenceCell, Slice, SliceFilter } from './types.ts';

/** tool_3 compose (P3): default slices = All + one per metadata value of each slice column. */
export function defaultSlices(dataset: Doc[], sliceColumns: string[]): Slice[] {
  const slices: Slice[] = [{ id: 'all', label: 'All', filter: { kind: 'all' }, custom: false }];
  for (const col of sliceColumns) {
    const values = [...new Set(dataset.map((d) => d.meta[col]).filter((v) => v !== undefined && v !== ''))].sort();
    if (values.length > 12) continue; // too many to be useful as columns
    for (const v of values)
      slices.push({ id: `meta:${col}=${v}`, label: `${col}: ${v}`, filter: { kind: 'meta', column: col, value: v }, custom: false });
  }
  return slices;
}

/** tool_3 select (P4): docs a filter picks out. */
export function sliceDocIds(filter: SliceFilter, dataset: Doc[], matches: Matches): string[] {
  switch (filter.kind) {
    case 'all':
      return dataset.map((d) => d.id);
    case 'meta':
      return dataset.filter((d) => d.meta[filter.column] === filter.value).map((d) => d.id);
    case 'text': {
      const q = filter.contains.toLowerCase();
      return dataset.filter((d) => d.text.toLowerCase().includes(q)).map((d) => d.id);
    }
    case 'concept': {
      const row = matches[filter.conceptId] ?? {};
      return dataset.filter((d) => (row[d.id] === 1) === filter.matched).map((d) => d.id);
    }
  }
}

export function describeFilter(f: SliceFilter, concepts: Concept[]): string {
  switch (f.kind) {
    case 'all': return 'All';
    case 'meta': return `${f.column} = ${f.value}`;
    case 'text': return `text contains "${f.contains}"`;
    case 'concept': {
      const c = concepts.find((x) => x.id === f.conceptId);
      return `${f.matched ? '' : 'not '}matching "${c?.name ?? f.conceptId}"`;
    }
  }
}

/** tool_3 compose: prevalence table (concept × slice counts). */
export function computePrevalence(concepts: Concept[], slices: Slice[], dataset: Doc[], matches: Matches): PrevalenceCell[] {
  const cells: PrevalenceCell[] = [];
  const sliceIds = new Map(slices.map((s) => [s.id, new Set(sliceDocIds(s.filter, dataset, matches))]));
  for (const c of concepts) {
    const row = matches[c.id] ?? {};
    const conceptTotal = dataset.filter((d) => row[d.id] === 1).length;
    for (const s of slices) {
      const ids = sliceIds.get(s.id)!;
      let count = 0;
      for (const id of ids) if (row[id] === 1) count++;
      cells.push({ conceptId: c.id, sliceId: s.id, count, sliceSize: ids.size, conceptTotal });
    }
  }
  return cells;
}
