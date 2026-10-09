// Process 5: (insights_whiteboard_1) + (followup_question_1) -> [model_1 generate]~ -> (followup_answer_1)
import type { FollowUp, Whiteboard } from '../../shared/types.ts';
import { newId } from '../lib/db.ts';
import { callModel } from '../model/provider.ts';
import { getBoard, saveBoard } from './board.ts';

export const FOLLOWUP_PROMPT = `You answer follow-up questions about an insights whiteboard. The whiteboard consists of a summary and sticky notes grouped by topic. Answer using only what is on the whiteboard; refer to topics or notes by their text when helpful. If the whiteboard does not contain the answer, say so and suggest what to look into. Be concise (at most ~150 words). Write plain text without Markdown formatting.`;

export function boardToText(b: Whiteboard): string {
  const parts = [`Summary: ${b.topicSummary}`];
  for (const g of b.groups) {
    parts.push(`\nTopic: ${g.topic}`);
    for (const n of b.notes.filter((n) => n.topic === g.topic)) parts.push(`- ${n.text}`);
  }
  return parts.join('\n');
}

export async function answerFollowup(boardId: string, question: string): Promise<FollowUp> {
  const board = getBoard(boardId);
  if (!board) throw new Error('Whiteboard not found');
  if (!question.trim()) throw new Error('Question is empty');
  const prior = board.followUps.slice(-3).map((f) => `Q: ${f.question}\nA: ${f.answer}`).join('\n\n');
  const out = await callModel<{ answer: string }>(
    {
      role: 'model_1',
      system: FOLLOWUP_PROMPT,
      prompt: `Whiteboard:\n${boardToText(board)}\n\n${prior ? `Earlier follow-ups:\n${prior}\n\n` : ''}Question: ${question.trim()}`,
      schema: { type: 'object', properties: { answer: { type: 'string' } }, required: ['answer'] },
    },
    (v) => {
      const a = (v as { answer?: unknown }).answer;
      if (typeof a !== 'string' || !a.trim()) throw new Error('Empty answer');
      return { answer: a.trim() };
    },
  );
  const fu: FollowUp = { id: newId(), question: question.trim(), answer: out.answer, createdAt: new Date().toISOString() };
  const fresh = getBoard(boardId)!;
  fresh.followUps.push(fu);
  saveBoard(fresh);
  return fu;
}
