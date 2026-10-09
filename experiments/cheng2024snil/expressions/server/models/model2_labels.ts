// model_2 assign: propositions_1 + entities_1 (+ game data) -> topic_1 + task_1
import { callModelJSON } from '../model.ts';
import { TASKS, TOPICS, type Entities, type GameData, type Proposition, type Task, type Topic } from '../../shared/types.ts';

const SYSTEM = `You label a data story about a basketball game.
Given atomic propositions decomposed from a user's insight, assign exactly one topic and one analysis task.
Topics:
- player_performance: one player's output is the focus
- team_performance: a team's overall output is the focus
- momentum: runs, leads changing, swings over time
- matchup: two players or two teams compared head to head
- clutch: decisive late-game plays
Tasks:
- trend: how a measure develops over time
- comparison: comparing values between subjects
- distribution: how a measure splits across players or periods
- extreme: the highest/lowest/record value
- value: a single notable number
Return ONLY JSON: {"topic": one of ${TOPICS.join('|')}, "task": one of ${TASKS.join('|')}, "reason": short string}.`;

export async function assignLabels(propositions: Proposition[], entities: Entities, game: GameData): Promise<{ topic: Topic; task: Task; reason: string }> {
  const prompt = `Teams: ${game.metadata.home.abbr} ${game.metadata.finalScore.home} - ${game.metadata.away.abbr} ${game.metadata.finalScore.away}
Entities: ${JSON.stringify(entities)}
Propositions:
${propositions.map((p) => `- ${p.text}`).join('\n')}`;
  return callModelJSON({ role: 'model_2', system: SYSTEM, prompt }, (v) => {
    const o = v as Record<string, unknown>;
    const topic = String(o.topic) as Topic;
    const task = String(o.task) as Task;
    if (!TOPICS.includes(topic)) throw new Error(`topic must be one of ${TOPICS.join(', ')}`);
    if (!TASKS.includes(task)) throw new Error(`task must be one of ${TASKS.join(', ')}`);
    return { topic, task, reason: String(o.reason ?? '') };
  });
}
