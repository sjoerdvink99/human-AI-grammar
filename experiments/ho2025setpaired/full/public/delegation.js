// Process 5 [tool_1 assign] and Process 6 [human_1 modify] on delegation_1.
export const COMPONENTS = ['reading', 'quiz', 'explanation', 'motivation'];
export const COMPONENT_LABELS = { reading: 'Reading', quiz: 'Quiz', explanation: 'Explanation', motivation: 'Motivation' };

export const MODES = {
  parent_takeover: { label: 'Parent takeover', blurb: 'The parent delivers everything; the robot stays silent.', robot: [] },
  parent_led: { label: 'Parent-led', blurb: 'The parent reads and asks the quiz; the robot explains and encourages.', robot: ['explanation', 'motivation'] },
  robot_led: { label: 'Robot-led', blurb: 'The robot reads, quizzes and explains; the parent adds encouragement.', robot: ['reading', 'quiz', 'explanation'] },
  robot_takeover: { label: 'Robot takeover', blurb: 'The robot delivers everything; the parent joins in when they like.', robot: [...COMPONENTS] },
};

/** mode_1 → delegation_1: { pages: [{ reading: 'parent'|'robot', ... }] } */
export function assignByMode(mode, pageCount) {
  const m = MODES[mode];
  if (!m) throw new Error(`unknown mode ${mode}`);
  return {
    mode,
    pages: Array.from({ length: pageCount }, () =>
      Object.fromEntries(COMPONENTS.map((c) => [c, m.robot.includes(c) ? 'robot' : 'parent']))),
  };
}

/** delegation_1 → delegation_2: reassign one component of one page (or all pages when page === 'all'). */
export function reassign(delegation, page, component, owner) {
  if (!COMPONENTS.includes(component) || !['parent', 'robot'].includes(owner)) throw new Error('bad reassignment');
  return {
    ...delegation,
    pages: delegation.pages.map((p, i) => (page === 'all' || i === page ? { ...p, [component]: owner } : p)),
  };
}

/** Whether the delegation still matches its mode exactly, or has been customized. */
export function isCustomized(delegation) {
  const base = assignByMode(delegation.mode, delegation.pages.length);
  return JSON.stringify(base.pages) !== JSON.stringify(delegation.pages);
}
