// tool_4 select — narrative template for the insight's topic and task.
// (topic) + (task) + evidence -> (story_template)
import type { StoryTemplate, Task, TemplateSlot, Topic } from '../../shared/types.ts';

const S = (role: string, rule: TemplateSlot['rule'], focus: TemplateSlot['focus']): TemplateSlot => ({ role, rule, focus });

const BASE: Record<Topic, { name: string; slots: TemplateSlot[] }> = {
  player_performance: {
    name: 'Star performance',
    slots: [S('The stat line', 'whole_game', 'entity'), S('Heating up', 'player_stretch', 'entity'), S('Taking over', 'player_stretch', 'entity'), S('Closing it out', 'closing', 'entity')],
  },
  team_battle: {
    name: 'Tale of two teams',
    slots: [S('Tale of the tape', 'whole_game', 'both_teams'), S('Opening exchange', 'opening', 'both_teams'), S('The decisive quarter', 'quarter', 'both_teams'), S('Final stretch', 'closing', 'both_teams')],
  },
  momentum_shift: {
    name: 'Momentum swing',
    slots: [S('Early control', 'opening', 'both_teams'), S('The run', 'run', 'leader'), S('The answer', 'run', 'leader'), S('How it ended', 'closing', 'both_teams')],
  },
  clutch_moment: {
    name: 'Crunch time',
    slots: [S('Setting the stage', 'whole_game', 'both_teams'), S('Pressure builds', 'run', 'leader'), S('Crunch time', 'closing', 'entity')],
  },
  game_recap: {
    name: 'Game recap',
    slots: [S('Opening quarter', 'opening', 'both_teams'), S('The turning point', 'run', 'leader'), S('Biggest quarter', 'quarter', 'both_teams'), S('The finish', 'closing', 'both_teams')],
  },
};

export function selectTemplate(topic: Topic, task: Task, hasPlayerEntities: boolean): StoryTemplate {
  const base = BASE[topic];
  let slots = base.slots.map((s) => ({ ...s }));
  // task-specific adjustments
  if (task === 'find_extreme' && !slots.some((s) => s.rule === 'peak')) slots.splice(slots.length - 1, 0, S('The high point', 'peak', 'leader'));
  if (task === 'compare') slots = slots.map((s) => (s.rule === 'whole_game' ? { ...s, focus: 'both_teams' as const } : s));
  if (task === 'distribution' && !slots.some((s) => s.rule === 'whole_game')) slots.unshift(S('Where the points came from', 'whole_game', 'both_teams'));
  if (task === 'trend') slots = slots.filter((s, i) => !(s.rule === 'whole_game' && i === 0 && topic !== 'player_performance'));
  if (!hasPlayerEntities) slots = slots.map((s) => (s.focus === 'entity' ? { ...s, focus: 'leader' as const } : s));
  return { id: `${topic}:${task}`, name: base.name, topic, task, slots };
}
