// @ts-check
// Process 1: (onboarding_survey_1) -> [human select] -> (initial_preferences_1)* -> [tool_3 compose]
//   -> (task_histories_1)* -> [model_1 generate]~ -> (task_histories_1)* + (user_knowledge_1)*
import { z } from 'zod';
import { callModel } from './model.js';
import { KnowledgeDraft } from './schemas.js';
import { ONBOARDING_SURVEY } from './survey.js';
import { composeInitialHistories } from './tools/memory.js';
import { getState, commitHistories, commitKnowledge, newId, save } from './store.js';

/**
 * [human select] happens in the UI; here we turn the selected option ids into initial_preferences_1*,
 * accepting only options that exist in the survey.
 * @param {Record<string, string[]>} selections
 */
export function toInitialPreferences(selections) {
  const prefs = [];
  for (const q of ONBOARDING_SURVEY.questions) {
    const chosen = (selections[q.id] ?? []).filter((v) => q.options.includes(v));
    for (const value of q.multi ? chosen : chosen.slice(0, 1)) {
      prefs.push({ questionId: q.id, question: q.text, topic: q.topic, value });
    }
  }
  return prefs;
}

/** [model_1 generate]~ : task_histories_1* → user_knowledge_1* */
export async function generateInitialKnowledge(/** @type {any[]} */ taskHistories) {
  const prompt = `The user answered an onboarding survey. Each entry below is a seed task history: the survey question and the options the user picked.

TASK HISTORIES (JSON):
${JSON.stringify(taskHistories.map((t) => ({ question: t.task.query, topic: t.task.criteria?.[0], picked: t.interests })), null, 2)}

Write the initial knowledge base about this user: 4–10 short third-person statements ("Prefers …", "Cares about …", "Usually …").
Each statement has a topic and a confidence (0–1): about 0.8 for what the user explicitly picked, lower (0.4–0.6) for cautious generalisations.
Do not repeat the same fact twice.`;
  const out = await callModel({
    role: 'model_1', op: 'generate', prompt, input: { taskHistories },
    schema: z.object({ knowledge: z.array(KnowledgeDraft).min(1).max(12) }),
  });
  const now = new Date().toISOString();
  return out.knowledge.map((k) => ({ ...k, id: newId('k'), source: /** @type {const} */ ('onboarding'), updatedAt: now }));
}

/** Runs process 1 end to end, reporting each step. */
export async function runOnboarding(/** @type {Record<string, string[]>} */ selections, /** @type {(e: any) => void} */ emit) {
  const initialPreferences = toInitialPreferences(selections);
  if (initialPreferences.length === 0) throw Object.assign(new Error('Select at least one option'), { status: 400 });
  getState().initialPreferences = initialPreferences;
  save();
  emit({ step: 'human select', id: 'initial_preferences_1', data: initialPreferences });

  const taskHistories = composeInitialHistories(initialPreferences);
  commitHistories(taskHistories, 'onboarding');
  emit({ step: 'tool_3 compose', id: 'task_histories_1', data: taskHistories });

  emit({ step: 'model_1 generate', status: 'running' });
  const knowledge = await generateInitialKnowledge(taskHistories);
  commitKnowledge(knowledge, 'onboarding');
  emit({ step: 'model_1 generate', id: 'user_knowledge_1', data: knowledge });
}
