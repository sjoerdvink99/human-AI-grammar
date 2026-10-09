// tool_3: executing the classifier for scoring and explanation.
//   process 2  [tool_3 evaluate]  r9 + r11 + r12 -> r13 (evaluation numeric)
//   process 2  [tool_3 translate] r9 + r11 + r12 + r13 -> r14* (explanation items)
import { executeClassifier, parseDsl } from "../dsl.js";
import type { Evaluation, ExplanationItem, InstanceRecord } from "../types.js";

/** [tool_3 evaluate] -> r13 */
export function evaluateInstance(dsl: string, instance: InstanceRecord, prediction: string): Evaluation {
  const ex = executeClassifier(parseDsl(dsl), instance.text);
  return {
    probabilities: ex.probabilities,
    confidence: ex.probabilities[prediction] ?? 0,
    agreesWithClassifier: ex.top === prediction && ex.margin > 1e-9,
    classifierTop: ex.top,
    tie: ex.margin <= 1e-9,
  };
}

/** [tool_3 translate] -> r14*: matched terms as signed contributions toward/against the prediction. */
export function translateExplanation(dsl: string, instance: InstanceRecord, prediction: string, evaluation: Evaluation): ExplanationItem[] {
  const ex = executeClassifier(parseDsl(dsl), instance.text);
  const items = ex.contributions.map((c) => ({
    term: c.term,
    label: c.label,
    weight: c.weight,
    // a term supports the prediction if it raises its score, or lowers a competitor's
    supports: c.label === prediction ? c.weight > 0 : c.weight < 0,
  }));
  // order by influence on the decision; evaluation is used to put the classifier's top label first on ties
  return items.sort(
    (a, b) =>
      Math.abs(b.weight) - Math.abs(a.weight) ||
      Number(b.label === evaluation.classifierTop) - Number(a.label === evaluation.classifierTop),
  );
}
