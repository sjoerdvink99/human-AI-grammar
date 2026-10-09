// Model steps. One prompt per operation, built only from the representations in the preceding state.
import { callModel, parseJsonReply } from './llm.js';
import { FEEDBACK_LABELS, ROLE_INFO, validateFeedbackLabels } from './tools.js';

/** model_1 generate~: draft_1 + prompt_1 -> ai_output_1 (language). */
export async function model1Generate(draft, prompt) {
  const system =
    'You are a writing assistant embedded in a text editor. You produce text the writer can paste into their document. ' +
    'Reply with ONLY the text to insert: no preamble, no explanations, no quotation marks, no markdown headings unless asked.';
  const user =
    `<draft>\n${draft || '(empty draft)'}\n</draft>\n\n` +
    `<request>\n${prompt}\n</request>\n\n` +
    'Write the text that fulfils the request for this draft.';
  const text = (await callModel({ system, prompt: user })).trim();
  if (!text) throw new Error('The model returned an empty output');
  return text;
}

/** model_2 assign: draft_2 + reader_role_1 + relevant_traces_1 -> feedback_labels_1* (categorical). */
export async function model2Assign(draft, role, relevantTraces) {
  const traces = relevantTraces.traces;
  if (!traces.length) return [];
  const info = ROLE_INFO[role];
  const system =
    'You help readers understand how AI assistance shaped a document. For each trace of AI-written text you assign exactly one feedback label ' +
    `from this fixed set: ${FEEDBACK_LABELS.join(', ')}.\n` +
    '- review_closely: the AI text carries substantive content (claims, arguments, ideas, facts) this reader should scrutinise.\n' +
    '- worth_noting: the AI contributed meaningfully but the reader need not scrutinise it.\n' +
    '- routine: minor wording, transitions or polishing.\n' +
    'Respond with JSON only: {"labels":[{"traceId":"...","label":"..."}]}';
  const traceText = traces
    .map((t) => {
      const parts = [`traceId: ${t.id}`, `text kept in document: """${t.keptText}"""`, `revised by writer: ${t.revised ? 'yes' : 'no'}`];
      if (t.promptText) parts.push(`writer's prompt: """${t.promptText}"""`);
      if (t.originalText) parts.push(`original AI output: """${t.originalText}"""`);
      return parts.join('\n');
    })
    .join('\n\n');
  const user =
    `<reader_role>${info.title}: ${info.description}</reader_role>\n\n` +
    `<document>\n${draft}\n</document>\n\n` +
    `<traces>\n${traceText}\n</traces>\n\n` +
    'Assign one label per traceId, judged from the perspective of this reader.';

  let lastMissing = [];
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const raw = parseJsonReply(await callModel({ system, prompt: user }));
      const { labels, missing } = validateFeedbackLabels(raw, traces);
      if (!missing.length) return labels;
      lastMissing = missing;
    } catch (e) {
      if (attempt === 1) throw e;
    }
  }
  throw new Error(`Model did not return valid labels for: ${lastMissing.join(', ')}`);
}
