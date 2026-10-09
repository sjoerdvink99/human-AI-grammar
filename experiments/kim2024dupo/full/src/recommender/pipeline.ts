// Processes 2 and 3: compose search -> solve -> translate -> execute -> evaluate -> select.
import type { Constraints, Dataset, Design, Device, Rule, Suggestion, Trace } from '../types';
import { buildAlterationProgram, buildExplorationProgram } from './asp';
import type { Solver } from './solver';
import { answerSetToRules } from '../grammar/translate';
import { applyRules } from '../grammar/compile';
import { scoreDesign, selectTop } from './evaluate';

let counter = 0;
const uid = (p: string) => `${p}${Date.now().toString(36)}${(counter++).toString(36)}`;

export interface PipelineResult {
  suggestions: Suggestion[];
  trace: Trace;
}

async function run(
  kind: 'exploration' | 'alteration',
  program: string,
  base: Design,
  source: Design,
  data: Dataset,
  device: Device,
  k: number,
  solver: Solver,
  parentId?: string,
): Promise<PipelineResult> {
  // [tool_3 execute]
  const solved = await solver(program, 0);
  const answerSets = solved.answerSets.map((s) => [...s].sort());
  // [tool_4 translate]
  const ruleSets: Rule[][] = answerSets.map(answerSetToRules);
  // [tool_4 execute]
  const candidates: Suggestion[] = ruleSets.map((rules, i) => ({
    id: uid(kind === 'exploration' ? 'e' : 'a'),
    kind,
    atoms: answerSets[i],
    rules,
    design: applyRules(base, rules),
    score: { preservation: 0, density: 0, total: 0, notes: [] },
    parentId,
  }));
  // [tool_2 evaluate]
  for (const c of candidates) c.score = scoreDesign(c.design, source, data, device);
  // [tool_2 select]
  const suggestions = selectTop(candidates, k);
  return {
    suggestions,
    trace: { kind, program, answerSets, rules: ruleSets, solveTime: solved.time, at: Date.now() },
  };
}

export function runExploration(
  source: Design,
  working: Design,
  data: Dataset,
  device: Device,
  constraints: Constraints,
  solver: Solver,
  k = 6,
): Promise<PipelineResult> {
  // [tool_2 compose]
  const program = buildExplorationProgram(working, data, device, constraints);
  return run('exploration', program, working, source, data, device, k, solver);
}

export function runAlteration(
  source: Design,
  focus: Suggestion,
  shownSets: string[][],
  data: Dataset,
  device: Device,
  constraints: Constraints,
  solver: Solver,
  k = 4,
): Promise<PipelineResult> {
  const program = buildAlterationProgram(focus.design, focus.atoms, shownSets, data, device, constraints);
  return run('alteration', program, focus.design, source, data, device, k, solver, focus.id);
}
