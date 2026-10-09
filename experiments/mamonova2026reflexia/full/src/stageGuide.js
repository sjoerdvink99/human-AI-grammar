// stage_guide (instruction record): prompts and tips for each stage of Gibbs' Reflective Cycle.
export const STAGES = [
  {
    key: 'description', title: 'Description',
    prompt: 'What happened? Describe your viewing over this period as plainly as you can.',
    tips: ['Look at the summary and image: what do you recognise?', 'When and where did you usually watch?', 'Stick to facts for now — judgements come later.'],
  },
  {
    key: 'feelings', title: 'Feelings',
    prompt: 'What were you thinking and feeling while (and after) watching?',
    tips: ['Name specific emotions: relaxed, bored, curious, guilty, inspired…', 'Did your feelings change during a session?', 'How did you feel seeing the summary?'],
  },
  {
    key: 'evaluation', title: 'Evaluation',
    prompt: 'What was good and what was bad about this viewing experience?',
    tips: ['Which videos added something to your week?', 'Which ones would you rather not have watched?', 'Try to be balanced.'],
  },
  {
    key: 'analysis', title: 'Analysis',
    prompt: 'What sense can you make of it? Why did your viewing go the way it did?',
    tips: ['Think about triggers: time of day, mood, recommendations, autoplay.', 'What needs was the viewing meeting?', 'Compare with weeks that felt different.'],
  },
  {
    key: 'conclusion', title: 'Conclusion',
    prompt: 'What else could you have done? What have you learned about your viewing?',
    tips: ['Summarise what you take from the previous stages.', 'What would you do differently?'],
  },
  {
    key: 'action_plan', title: 'Action Plan',
    prompt: 'If this happened again, what would you do? Plan your future viewing.',
    tips: ['Make it concrete: when, what, how much.', 'Pick one or two small changes.', 'How will you notice if it is working?'],
  },
];

/** tool_1 select: the stage guide for the given stage index (null once all six are done). */
export function selectStage(index) {
  return index >= 0 && index < STAGES.length ? { index, total: STAGES.length, ...STAGES[index] } : null;
}
