// The shared recommendation pipeline of processes 2 and 3:
// [tool_3 execute] → [tool_4 translate] → [tool_4 execute] → [tool_2 evaluate] → [tool_2 select]
import type { ExecutedChart, Row, Solution } from './types';
import { solve } from './tools/tool3_solver';
import { executeSpec, solutionToVegaLite } from './tools/tool4_vegalite';
import { evaluate, selectTop } from './tools/tool2_recommender';

export interface PipelineRun {
  program: string; // r8 / r16
  solutions: Solution[]; // r9* / r17*
  vlTexts: string[]; // r10* / r18*
  executed: ExecutedChart[]; // r11* / r19*
  costs: number[]; // r12* / r20*
  selected: ExecutedChart[]; // r13* / r21*
  errors: string[];
  ms: number;
}

export function runPipeline(program: string, rows: Row[], k: number, idPrefix: string): PipelineRun {
  const t0 = performance.now();
  const solutions = solve(program, idPrefix);
  const vlTexts = solutions.map(solutionToVegaLite);
  const executed: ExecutedChart[] = [];
  const errors: string[] = [];
  solutions.forEach((s, i) => {
    try {
      executed.push(executeSpec(vlTexts[i], s, rows));
    } catch (e) {
      errors.push(`${s.id}: ${(e as Error).message}`);
    }
  });
  const costs = evaluate(executed);
  const selected = selectTop(executed, costs, k);
  return { program, solutions, vlTexts, executed, costs, selected, errors, ms: performance.now() - t0 };
}
