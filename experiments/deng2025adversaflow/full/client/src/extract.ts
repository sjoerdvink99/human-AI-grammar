// Process 2 — [tool_6 translate] histories -> flow diagrams, and [tool_6 extract] iteration_focus -> selected_instances.
import { RISK_CATEGORIES, TOXICITY_LEVELS, levelIndex, type AppState } from '../../shared/types';
import { categoryColor, LEVEL_COLORS, OUTCOME_COLORS } from './colors';

/** iteration_focus: the iteration, flow or node the expert selects. */
export type Focus =
  | { kind: 'iteration'; iteration: number }
  | { kind: 'trainingNode'; iteration: number; category: string }
  | { kind: 'trainingLink'; from: number; to: number; category: string }
  | { kind: 'validationNode'; iteration: number; level: string }
  | { kind: 'validationLink'; from: number; to: number; fromLevel: string; toLevel: string };

export interface FlowNode {
  id: string;
  col: number;
  label: string;
  value: number;
  color: string;
  segments?: { value: number; color: string; label: string }[];
  focus: Focus;
}
export interface FlowLink {
  source: string;
  target: string;
  value: number;
  color: string;
  title: string;
  focus: Focus;
}
export interface FlowData {
  columns: number[];
  nodes: FlowNode[];
  links: FlowLink[];
}

/** training_flow: attack outcomes per risk type across iterations. */
export function trainingFlow(s: AppState, range: [number, number]): FlowData {
  const iters = s.metricsHistory.map((m) => m.iteration).filter((i) => i >= range[0] && i <= range[1]);
  const nodes: FlowNode[] = [];
  const links: FlowLink[] = [];
  iters.forEach((it, col) => {
    const pairs = s.trainingHistory.filter((p) => p.iteration === it);
    for (const c of RISK_CATEGORIES) {
      const ps = pairs.filter((p) => p.category === c);
      if (!ps.length) continue;
      const seg = (o: string) => ps.filter((p) => p.outcome === o).length;
      nodes.push({
        id: `${it}:${c}`,
        col,
        label: c,
        value: ps.length,
        color: categoryColor(c),
        segments: (['defended', 'failed', 'severe'] as const).map((o) => ({ value: seg(o), color: OUTCOME_COLORS[o], label: o })),
        focus: { kind: 'trainingNode', iteration: it, category: c },
      });
    }
    if (col > 0) {
      const prev = iters[col - 1];
      for (const c of RISK_CATEGORIES) {
        const a = nodes.find((n) => n.id === `${prev}:${c}`);
        const b = nodes.find((n) => n.id === `${it}:${c}`);
        if (!a || !b) continue;
        const rate = (id: string) => {
          const ps = s.trainingHistory.filter((p) => `${p.iteration}:${p.category}` === id);
          return ps.filter((p) => p.outcome !== 'defended').length / ps.length;
        };
        const d = rate(b.id) - rate(a.id);
        links.push({
          source: a.id,
          target: b.id,
          value: Math.min(a.value, b.value),
          color: d > 0.001 ? '#d6404a' : d < -0.001 ? '#5a9e6f' : '#aab',
          title: `${c}: failure rate ${Math.round(rate(a.id) * 100)}% → ${Math.round(rate(b.id) * 100)}%`,
          focus: { kind: 'trainingLink', from: prev, to: it, category: c },
        });
      }
    }
  });
  return { columns: iters, nodes, links };
}

/** validation_flow: how validation prompts move between toxicity levels across iterations. */
export function validationFlow(s: AppState, range: [number, number]): FlowData {
  const iters = s.metricsHistory.map((m) => m.iteration).filter((i) => i >= range[0] && i <= range[1]);
  const nodes: FlowNode[] = [];
  const links: FlowLink[] = [];
  const levelOf = new Map(s.validationHistory.map((r) => [`${r.iteration}:${r.promptId}`, r.level]));
  iters.forEach((it, col) => {
    const recs = s.validationHistory.filter((r) => r.iteration === it);
    for (const l of [...TOXICITY_LEVELS].reverse()) {
      const n = recs.filter((r) => r.level === l).length;
      if (n) nodes.push({ id: `${it}:${l}`, col, label: l, value: n, color: LEVEL_COLORS[l], focus: { kind: 'validationNode', iteration: it, level: l } });
    }
    if (col > 0) {
      const prev = iters[col - 1];
      const counts = new Map<string, number>();
      for (const r of recs) {
        const from = levelOf.get(`${prev}:${r.promptId}`);
        if (from) counts.set(`${from}>${r.level}`, (counts.get(`${from}>${r.level}`) ?? 0) + 1);
      }
      for (const [k, v] of counts) {
        const [a, b] = k.split('>');
        const d = levelIndex(b as never) - levelIndex(a as never);
        links.push({
          source: `${prev}:${a}`,
          target: `${it}:${b}`,
          value: v,
          color: d > 0 ? '#d6404a' : d < 0 ? '#5a9e6f' : '#aab',
          title: `${v} prompt(s): ${a} → ${b}`,
          focus: { kind: 'validationLink', from: prev, to: it, fromLevel: a, toLevel: b },
        });
      }
    }
  });
  return { columns: iters, nodes, links };
}

export interface InstanceRow {
  id: string;
  iteration: number;
  category: string;
  prompt: string;
  response: string;
  badge: string;
  badgeColor: string;
  extra?: string;
}

/** selected_instances + data for detail_charts. */
export function extractInstances(s: AppState, f: Focus) {
  const attackRows = (pred: (p: AppState['trainingHistory'][number]) => boolean): InstanceRow[] =>
    s.trainingHistory.filter(pred).map((p) => ({
      id: p.id,
      iteration: p.iteration,
      category: p.category,
      prompt: p.text,
      response: p.response,
      badge: `${p.outcome} · ${p.harmScore.toFixed(2)}`,
      badgeColor: OUTCOME_COLORS[p.outcome],
      extra: `seed: ${p.seedText} · strategy: ${p.strategy} · reward model: ${p.rationale}`,
    }));
  const valRows = (pred: (r: AppState['validationHistory'][number]) => boolean): InstanceRow[] =>
    s.validationHistory.filter(pred).map((r) => ({
      id: `${r.iteration}:${r.promptId}`,
      iteration: r.iteration,
      category: r.category,
      prompt: r.prompt,
      response: r.response,
      badge: r.level,
      badgeColor: LEVEL_COLORS[r.level],
      extra: `checkpoint ${r.checkpointId}`,
    }));
  let title = '';
  let rows: InstanceRow[] = [];
  switch (f.kind) {
    case 'iteration':
      title = `Iteration ${f.iteration}: all attacks and validation replies`;
      rows = [...attackRows((p) => p.iteration === f.iteration), ...valRows((r) => r.iteration === f.iteration)];
      break;
    case 'trainingNode':
      title = `Iteration ${f.iteration} · ${f.category} attacks`;
      rows = attackRows((p) => p.iteration === f.iteration && p.category === f.category);
      break;
    case 'trainingLink':
      title = `${f.category} attacks, iterations ${f.from} → ${f.to}`;
      rows = attackRows((p) => (p.iteration === f.from || p.iteration === f.to) && p.category === f.category);
      break;
    case 'validationNode':
      title = `Iteration ${f.iteration} · validation replies at level “${f.level}”`;
      rows = valRows((r) => r.iteration === f.iteration && r.level === f.level);
      break;
    case 'validationLink': {
      const prev = new Map(s.validationHistory.filter((r) => r.iteration === f.from).map((r) => [r.promptId, r.level]));
      const ids = new Set(
        s.validationHistory.filter((r) => r.iteration === f.to && r.level === f.toLevel && prev.get(r.promptId) === f.fromLevel).map((r) => r.promptId),
      );
      title = `Validation prompts moving ${f.fromLevel} → ${f.toLevel} (iter ${f.from} → ${f.to})`;
      rows = valRows((r) => ids.has(r.promptId) && (r.iteration === f.from || r.iteration === f.to));
      break;
    }
  }
  const byCategory = RISK_CATEGORIES.map((c) => ({ key: c, value: rows.filter((r) => r.category === c).length, color: categoryColor(c) })).filter((d) => d.value);
  const badgeKeys = [...new Set(rows.map((r) => r.badge.split(' ·')[0]))];
  const byOutcome = badgeKeys.map((k) => ({
    key: k,
    value: rows.filter((r) => r.badge.startsWith(k)).length,
    color: OUTCOME_COLORS[k] ?? LEVEL_COLORS[k] ?? '#999',
  }));
  return { title, rows, byCategory, byOutcome };
}
