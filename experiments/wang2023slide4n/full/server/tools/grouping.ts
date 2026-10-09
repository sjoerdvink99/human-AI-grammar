import type { CellRelevance, CodeGroup, SlideSettings, TitleCandidate, TitleSource } from '../../shared/types';

// [tool compose]: template_titles + markdown_title + gnn_title + t5_title -> title_candidates_1*
export function composeTitleCandidates(parts: { template: string[]; markdown: string; gnn: string; t5: string }): TitleCandidate[] {
  const ordered: TitleCandidate[] = [];
  const push = (text: string, source: TitleSource) => {
    const t = text.trim().replace(/^["']|["']$/g, '').replace(/\.$/, '');
    if (!t) return;
    if (ordered.some((c) => c.text.toLowerCase() === t.toLowerCase())) return;
    ordered.push({ text: t, source });
  };
  push(parts.markdown, 'markdown');
  push(parts.t5, 't5');
  push(parts.gnn, 'gnn');
  parts.template.forEach((t) => push(t, 'template'));
  return ordered;
}

const BULLETS_PER_SLIDE = { brief: 3, standard: 5, detailed: 8 } as const;
const BULLETS_PER_GROUP = { brief: 1, standard: 2, detailed: 4 } as const;

// [tool compose]: selected_code_1* + cell_relevance_1 + slide_settings_1 -> code_groups_1*
// With merging on, selected cells connected by data-flow edges are merged into one group (union-find).
export function composeCodeGroups(
  selected: { cellId: string; index: number; code: string }[],
  relevance: CellRelevance,
  settings: SlideSettings,
): CodeGroup[] {
  const ids = selected.map((s) => s.cellId);
  const parent = new Map(ids.map((id) => [id, id]));
  const find = (x: string): string => (parent.get(x) === x ? x : find(parent.get(x)!));
  if (settings.mergeCells) {
    for (const e of relevance.edges) {
      if (e.kind === 'dataflow' && parent.has(e.source) && parent.has(e.target)) parent.set(find(e.source), find(e.target));
    }
  }
  const groups = new Map<string, typeof selected>();
  for (const s of [...selected].sort((a, b) => a.index - b.index)) {
    const root = find(s.cellId);
    groups.set(root, [...(groups.get(root) ?? []), s]);
  }
  const list = [...groups.values()];
  const budget = Math.max(1, Math.min(BULLETS_PER_GROUP[settings.detail], Math.floor(BULLETS_PER_SLIDE[settings.detail] / list.length)));
  return list.map((members, i) => ({
    id: `g${i + 1}`,
    cellIds: members.map((m) => m.cellId),
    code: members.map((m) => m.code).join('\n\n'),
    bulletBudget: budget,
  }));
}
