// Process 5 — Update User Knowledge from Task History (model_1 steps).
import { callModel } from '../llm.js';
import { knowledgeUpdateSchema, proposalsSchema, proposalConfidenceSchema } from '../schemas.js';
import { taskText } from './match.js';
import { mergeUpdates } from './p34_questions.js';

const fmtK = (k) => `${k.id}: content="${k.content}" scope="${k.scope}" confidence=${k.confidence}`;
const fmtT = (t) => `${t.id}: ${taskText(t)} | wanted: ${(t.feedback?.wanted || []).join(', ')} | unwanted: ${(t.feedback?.unwanted || []).join(', ')}${t.feedback?.notes ? ` | notes: ${t.feedback.notes}` : ''}`;

/** [model_1 modify]~ task_histories_2 + user_knowledge_2 → user_knowledge_3 */
export async function adjustKnowledge(userKnowledge, newTask) {
  const prompt = `The user just finished a search and gave feedback on which information was wanted or unwanted.
Task with feedback:
${fmtT(newTask)}
Stored cross-task preferences:
${userKnowledge.map(fmtK).join('\n') || '(none)'}

Compare the feedback with the stored preferences. Return in "updated" only the preferences that should change, using their id:
- confirmed by the feedback → raise confidence;
- contradicted (marked unwanted for a task inside its scope) → lower confidence or narrow the scope;
- applied to a task outside its scope and confirmed → broaden the scope.
Describe each adjustment in "change". Return an empty list if nothing should change. Do not add new preferences here.`;
  const out = await callModel({ role: 'model_1', task: 'p5 modify user_knowledge', prompt, schema: knowledgeUpdateSchema });
  const known = new Set(userKnowledge.map((k) => k.id));
  const updates = out.updated.filter((u) => known.has(u.id));
  return { userKnowledge: mergeUpdates(userKnowledge, updates, 'feedback'), changes: updates.map((u) => ({ id: u.id, change: u.change })) };
}

/** [model_1 generate]~ related_tasks_2 + task histories + user_knowledge_3 → knowledge_proposals_1 */
export async function proposeKnowledge(userKnowledge, relatedTasks, taskHistories, newTask) {
  const hist = new Map(taskHistories.map((t) => [t.id, t]));
  const tasks = [newTask, ...relatedTasks.map((r) => hist.get(r.taskId)).filter(Boolean)];
  const prompt = `Propose new cross-task preferences generalized from these related tasks (the first is the one just completed):
${tasks.map(fmtT).join('\n')}
Already known preferences (do not repeat or rephrase them):
${userKnowledge.map((k) => `- ${k.content} (scope: ${k.scope})`).join('\n') || '(none)'}

Return 0-4 knowledge_proposals. Each must be supported by a pattern that recurs across at least two of the tasks above; list those task ids in supportingTaskIds. Scope should name the class of tasks the pattern spans.`;
  const out = await callModel({ role: 'model_1', task: 'p5 generate knowledge_proposals', prompt, schema: proposalsSchema });
  const ids = new Set(tasks.map((t) => t.id));
  return out.knowledge_proposals
    .map((p) => ({ content: p.content.trim(), scope: p.scope.trim(), supportingTaskIds: [...new Set(p.supportingTaskIds.filter((id) => ids.has(id)))] }))
    .filter((p) => p.content && p.scope);
}

/** [model_1 evaluate]~ knowledge_proposals_1 → proposal_confidences_1 */
export async function scoreProposals(proposals, taskHistories) {
  if (!proposals.length) return [];
  const hist = new Map(taskHistories.map((t) => [t.id, t]));
  const prompt = `Rate how confident you are that each proposed user preference is real and correctly scoped, given its supporting evidence. Confidence 0-1.
${proposals.map((p, i) => `[${i}] content="${p.content}" scope="${p.scope}"\n    evidence:\n${p.supportingTaskIds.map((id) => hist.get(id)).filter(Boolean).map((t) => `      ${fmtT(t)}`).join('\n') || '      (none)'}`).join('\n')}
Return one entry per index.`;
  const out = await callModel({ role: 'model_1', task: 'p5 evaluate proposal_confidences', prompt, schema: proposalConfidenceSchema });
  const byIdx = new Map(out.proposal_confidences.map((c) => [c.index, c.confidence]));
  return proposals.map((_, i) => (byIdx.has(i) ? byIdx.get(i) : 0));
}
