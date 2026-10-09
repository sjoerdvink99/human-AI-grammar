// Process 5 — Q&A on Generated Insights
// (insights_whiteboard_1) + (followup_question_1) -> [model_1 generate]~ -> (followup_answer_1)
import { callModel, asObject, asString } from '../model.ts';
import { newId, now, save } from '../store.ts';
import type { ChatMessage, InsightsWidget } from '../types.ts';

export function askFollowup(w: InsightsWidget, question: string): ChatMessage {
  if (w.status !== 'done') throw Object.assign(new Error('The whiteboard is not ready yet.'), { status: 400 });
  const msg: ChatMessage = { id: newId('fq_'), question, status: 'running', askedAt: now() };
  w.followups.push(msg);
  save();
  void answerFollowup(w, msg);
  return msg;
}

/** Serializes the whiteboard (themes, notes, synthesis) as the model's only context. */
function whiteboardText(w: InsightsWidget) {
  const groups = w.groups.map((g) => {
    const notes = w.stickyNotes.filter((n) => n.theme === g.theme).map((n) => `- ${n.text}${n.sourcePageTitle ? ` (source: ${n.sourcePageTitle})` : ''}`);
    return `### ${g.theme}\n${notes.join('\n')}`;
  });
  return `Whiteboard "${w.title}"\n\n${groups.join('\n\n')}\n\n### Synthesis\n${w.topicSummary}`;
}

async function answerFollowup(w: InsightsWidget, msg: ChatMessage) {
  try {
    const history = w.followups
      .filter((m) => m.id !== msg.id && m.status === 'done')
      .slice(-4)
      .map((m) => `User: ${m.question}\nAssistant: ${m.answer}`)
      .join('\n\n');
    const out = await callModel(
      {
        op: 'p5.generate',
        system:
          'You answer follow-up questions about a previously generated insights whiteboard (themes, sticky notes, and a synthesis). Use only the whiteboard content; refer to themes and notes explicitly. If the whiteboard does not support an answer, say so.',
        prompt: `${whiteboardText(w)}\n\n${history ? `Earlier follow-ups:\n${history}\n\n` : ''}Question: ${msg.question}`,
        schema: { type: 'object', properties: { answer: { type: 'string' } }, required: ['answer'] },
      },
      (v) => asString(asObject(v).answer, 'answer'),
    );
    msg.answer = out;
    msg.status = 'done';
  } catch (e) {
    msg.status = 'error';
    msg.error = (e as Error).message;
  }
  save();
}
