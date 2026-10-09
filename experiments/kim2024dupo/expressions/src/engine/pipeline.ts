// Runs the tool chains of process 2 (exploration) and process 3 (alteration).
import type { Atom, Constraints, Design, Rule, SearchProgram, Suggestion } from '../types';
import { composeAlterationSearch, composeExplorationSearch } from './search';
import { solve } from './solver';
import { applyRules, atomsToRules } from './rules';
import { evaluateDesign, selectDiverseTopK } from './evaluate';
import { composeWorkingDesign, newId } from './design';

export interface PipelineResult {
  search: SearchProgram; // exploration_search / alteration_search
  candidates: Atom[][]; // exploration_candidates / alteration_candidates
  rules: Rule[][]; // exploration_rules / alteration_rules
  scored: Suggestion[]; // candidate_designs + candidate_scores
  selected: Suggestion[]; // exploration_designs / alteration_designs
}

function runChain(base: Design, search: SearchProgram, k: number, labelPrefix: string): PipelineResult {
  // [tool_3 execute]
  const candidates = solve(search);
  // [tool_4 translate]
  const rules = candidates.map((atoms) => atomsToRules(atoms, base));
  // [tool_4 execute]
  const designs: Design[] = candidates.map((atoms, i) => ({
    ...applyRules({ ...base, rules: [] }, rules[i]),
    id: newId(labelPrefix), label: '', atoms, version: 1, parentId: base.id,
  }));
  // [tool_2 evaluate]
  const scored: Suggestion[] = designs.map((d, i) => ({ design: d, rules: rules[i], score: evaluateDesign(d, candidates[i].length) }));
  // [tool_2 select]
  const selected = selectDiverseTopK(scored, k).map((s, i) => ({
    ...s, design: { ...s.design, label: `${labelPrefix === 'exp' ? 'Suggestion' : 'Alteration'} ${i + 1}` },
  }));
  return { search, candidates, rules, scored, selected };
}

/** Process 2, from working_design_1 to exploration_designs_1. */
export function runExploration(working: Design, constraints: Constraints): PipelineResult {
  const search = composeExplorationSearch(working, constraints); // [tool_2 compose]
  return runChain(working, search, constraints.suggestions, 'exp');
}

/** Process 3, from exploration_focus_1 to alteration_designs_1. */
export function runAlteration(source: Design, focus: Design, constraints: Constraints): PipelineResult {
  const base = composeWorkingDesign(source, focus.device);
  const search = composeAlterationSearch(base, focus, constraints); // [tool_2 compose]
  return runChain(base, search, constraints.suggestions, 'alt');
}
