// JSON-file persistence for codings, decisions and feedback.
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

export const DECISIONS = ['approve', 'reject', 'unsure'];

export class Store {
  constructor(path) {
    this.path = path;
    this.data = existsSync(path)
      ? JSON.parse(readFileSync(path, 'utf8'))
      : { assignments: {}, decisions: {}, feedback: [] };
  }

  save() {
    if (!this.path) return;
    mkdirSync(dirname(this.path), { recursive: true });
    writeFileSync(this.path, JSON.stringify(this.data, null, 2));
  }

  coding(snippetId) {
    return (this.data.assignments[snippetId] ??= { human: [], accepted: [] });
  }

  /** P1 [human assign]: toggle a theme in human_themes_1. Unchecking also removes an accepted AI theme. */
  setHumanTheme(snippetId, themeId, checked) {
    const c = this.coding(snippetId);
    c.human = c.human.filter((t) => t !== themeId);
    if (checked) c.human.push(themeId);
    else c.accepted = c.accepted.filter((t) => t !== themeId);
    this.save();
    return c;
  }

  /**
   * P4 [human evaluate] records recommendation_decision_1;
   * P5 [tool assign] assigns accepted_theme_1 when the decision is approve.
   */
  applyDecision(snippetId, themeId, decision) {
    if (!DECISIONS.includes(decision)) throw new Error(`invalid decision: ${decision}`);
    (this.data.decisions[snippetId] ??= {})[themeId] = decision;
    const c = this.coding(snippetId);
    c.accepted = c.accepted.filter((t) => t !== themeId);
    if (decision === 'approve') c.accepted.push(themeId);
    this.save();
    return { coding: c, decisions: this.data.decisions[snippetId] };
  }

  addFeedback(record) {
    this.data.feedback.push(record);
    this.save();
    return record;
  }
}
