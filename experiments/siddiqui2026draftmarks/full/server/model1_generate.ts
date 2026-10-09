// Process 1, [model_1 generate]~ : draft_1 + prompt_1 -> ai_output_1
import { callModel } from './llm.js';

const SYSTEM = `You are an AI writing assistant embedded in a document editor.
The author gives you a request about their document. Answer with ONLY the text that answers the request:
- If the request asks for text (write, continue, rephrase, shorten, expand, fix), return just that text, ready to be inserted into the document, with no preamble, no quotes and no markdown.
- If the request asks for feedback or ideas, return the feedback as short plain prose.
Match the language, tone and style of the document.`;

export async function generateAiOutput(draftText: string, prompt: string, contextText: string): Promise<string> {
  const user = [
    '<document>',
    draftText.trim() || '(the document is still empty)',
    '</document>',
    contextText.trim() ? `<selected_text>\n${contextText.trim()}\n</selected_text>` : '',
    `<request>\n${prompt.trim()}\n</request>`,
  ]
    .filter(Boolean)
    .join('\n');
  const text = await callModel({ role: 'model_1', system: SYSTEM, user });
  const cleaned = text.replace(/^```[a-z]*\n?|```$/g, '').trim();
  if (!cleaned) throw new Error('model_1 returned empty text');
  return cleaned;
}
