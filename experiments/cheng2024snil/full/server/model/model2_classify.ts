// model_2 assign — text classification of the insight into a topic and an analysis task.
// (insight) + (entities) + (propositions)* -> (topic) + (task)
import { TASKS, TOPICS, type Entities, type Proposition, type Task, type Topic } from '../../shared/types.ts';
import { callModel } from './provider.ts';

const SCHEMA = {
  type: 'object',
  properties: {
    topic: { type: 'string', enum: [...TOPICS] },
    task: { type: 'string', enum: [...TASKS] },
  },
  required: ['topic', 'task'],
};

const SYSTEM = `You are a text classifier for basketball insights. Output exactly one topic and one task label.
Topics:
- player_performance: the insight is about what one or more individual players did
- team_battle: the insight compares or contrasts the two teams overall
- momentum_shift: runs, comebacks, leads blown, swings in the score
- clutch_moment: the decisive final minutes or a game-deciding play
- game_recap: a general summary of the game without a single focus
Tasks (the analysis needed to support the insight):
- retrieve_value: report specific numbers
- compare: compare two or more subjects
- trend: change over time during the game
- find_extreme: the best, most, highest, or a record
- distribution: how something is spread across players, quarters or shot types`;

export async function classifyInsight(insight: string, entities: Entities, propositions: Proposition[]): Promise<{ topic: Topic; task: Task }> {
  const prompt =
    `Insight: ${insight}\n` +
    `Entities: ${JSON.stringify({ players: entities.players.map((p) => p.name), teams: entities.teams.map((t) => t.name), other: entities.other.map((o) => `${o.text} (${o.kind})`) })}\n` +
    `Relations: ${propositions.map((p) => `(${p.subject}; ${p.relation}; ${p.object})`).join(' ') || 'none'}`;
  const out = await callModel<{ topic: string; task: string }>({ role: 'model_2', tier: 'small', system: SYSTEM, prompt, schema: SCHEMA });
  // enforce the fixed label sets
  const topic = (TOPICS as readonly string[]).includes(out.topic) ? (out.topic as Topic) : 'game_recap';
  const task = (TASKS as readonly string[]).includes(out.task) ? (out.task as Task) : 'retrieve_value';
  return { topic, task };
}
