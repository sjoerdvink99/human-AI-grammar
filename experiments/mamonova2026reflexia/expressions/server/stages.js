// [tool_1 select] -> stage_guide_1 : deterministic choice of the current reflection stage.
// The framework (Gibbs' reflective cycle) is a choice the design left open; see NOTES.md.

export const STAGES = [
  {
    id: 'description',
    name: 'Description',
    goal: 'Recall what you actually watched this week, without judging it yet.',
    question: 'Looking at the summary and picture, what did your week of watching look like? What stands out?',
  },
  {
    id: 'feelings',
    name: 'Feelings',
    goal: 'Notice how you felt before, during and after watching.',
    question: 'How did you feel while watching these videos, and how did you feel afterwards?',
  },
  {
    id: 'evaluation',
    name: 'Evaluation',
    goal: 'Weigh what was good and what was not so good about this week\'s viewing.',
    question: 'What was valuable about this week\'s viewing, and what was not?',
  },
  {
    id: 'analysis',
    name: 'Analysis',
    goal: 'Make sense of why your viewing looked like this.',
    question: 'Why do you think you watched what you did, when you did? What was going on in your week?',
  },
  {
    id: 'conclusion',
    name: 'Conclusion',
    goal: 'Draw out what you have learned about your viewing habits.',
    question: 'What have you learned about your viewing habits from this reflection?',
  },
  {
    id: 'action_plan',
    name: 'Action plan',
    goal: 'Decide what, if anything, you want to keep or change next week.',
    question: 'What would you like to keep doing, or do differently, next week?',
  },
];

/** Returns the stage_guide record for a stage index, or null when the reflection is complete. */
export function selectStage(index) {
  const i = Number(index);
  if (!Number.isInteger(i) || i < 0) throw new Error('stage index must be a non-negative integer');
  if (i >= STAGES.length) return null;
  return { index: i, total: STAGES.length, ...STAGES[i] };
}
