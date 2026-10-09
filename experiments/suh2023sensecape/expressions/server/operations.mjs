// One entry per model operation in the design. Each has:
//   compose(input) -> {role, system, prompt, schema?}   (the [tool compose]/[tool extract] prompt step)
//   validate(output, input) -> typed result             (validation of the ~ generative output)
// Prompts are built only from the representations in the state preceding the model step.

const listSchema = (key, min, max) => ({
  type: 'object',
  properties: { [key]: { type: 'array', items: { type: 'string' }, minItems: min, maxItems: max } },
  required: [key],
  additionalProperties: false,
});

const cleanList = (arr, min, max, what) => {
  if (!Array.isArray(arr)) throw new Error(`Expected a list of ${what}`);
  const seen = new Set();
  const out = [];
  for (const s of arr) {
    if (typeof s !== 'string') continue;
    const t = s.replace(/^\s*(?:[-*•]|\d+[.)])\s*/, '').trim();
    if (!t || seen.has(t.toLowerCase())) continue;
    seen.add(t.toLowerCase());
    out.push(t);
  }
  if (out.length < min) throw new Error(`Model returned too few ${what} (${out.length})`);
  return out.slice(0, max);
};

const nonEmpty = (t, what) => {
  const s = (typeof t === 'string' ? t : '').trim();
  if (!s) throw new Error(`Model returned an empty ${what}`);
  return s;
};

const ANSWER_SYSTEM =
  'You are a knowledgeable assistant embedded in a visual canvas for exploring topics. ' +
  'Answer clearly in plain prose of 2-5 short paragraphs separated by blank lines. ' +
  'Do not use Markdown headings or tables; simple sentences work best because the answer is shown on a canvas node.';

const BRAINSTORM_SYSTEM =
  'You help people explore a topic on a visual canvas by proposing concise items. ' +
  'Return only the requested JSON.';

const contextBlock = (ctx) => (ctx && ctx.trim() ? `\n\nCanvas topic for context: ${ctx.trim()}` : '');

export const OPERATIONS = {
  // Process 2: [tool extract] prompt_1 from selected node -> [model_1 generate]~ response_1
  answer: {
    compose: ({ text, canvasTopic }) => ({
      role: 'model_1',
      system: ANSWER_SYSTEM,
      prompt: `${text}${contextBlock(canvasTopic)}`,
    }),
    validate: (out) => ({ answer: nonEmpty(out.text, 'response') }),
  },

  // Process 6: followup_prompt_1 -> [model_1 generate]~ followup_response_1 (loop on response_1)
  followup: {
    compose: ({ thread, question }) => ({
      role: 'model_1',
      system: ANSWER_SYSTEM,
      prompt:
        'Conversation so far:\n' +
        thread.map((ex, i) => `Q${i + 1}: ${ex.prompt}\nA${i + 1}: ${ex.answer}`).join('\n\n') +
        `\n\nFollow-up question: ${question}\nAnswer the follow-up question.`,
    }),
    validate: (out) => ({ answer: nonEmpty(out.text, 'follow-up response') }),
  },

  // Process 3: [tool compose] explanation_prompt_1 -> [model_1 generate]~ explanation_1
  explain: {
    compose: ({ text, canvasTopic }) => ({
      role: 'model_1',
      system: ANSWER_SYSTEM,
      prompt:
        `Explain the following concept or statement in simple terms for someone new to it, ` +
        `in one or two short paragraphs:\n\n"${text}"${contextBlock(canvasTopic)}`,
    }),
    validate: (out) => ({ explanation: nonEmpty(out.text, 'explanation') }),
  },

  // Process 11: extracted_text_1 (+ its source on canvas_7) -> [model_1 generate]~ extracted_content_explanation_1
  explainExtracted: {
    compose: ({ text, sourceText }) => ({
      role: 'model_1',
      system: ANSWER_SYSTEM,
      prompt:
        `A reader highlighted this passage:\n\n"${text}"\n\n` +
        (sourceText ? `It was taken from this text:\n"""${sourceText}"""\n\n` : '') +
        'Explain what the highlighted passage means and why it matters, in one or two short paragraphs.',
    }),
    validate: (out) => ({ explanation: nonEmpty(out.text, 'explanation') }),
  },

  // Process 4: question_prompt_1 -> [model_2 generate]~ questions_1*
  questions: {
    compose: ({ text, canvasTopic }) => ({
      role: 'model_2',
      system: BRAINSTORM_SYSTEM,
      prompt:
        `Propose 4 insightful follow-up questions someone exploring the following could ask next. ` +
        `Each question must be a single sentence ending in a question mark.\n\n"${text}"${contextBlock(canvasTopic)}`,
      schema: listSchema('questions', 3, 5),
    }),
    validate: (out) => ({
      questions: cleanList(out.data?.questions, 1, 5, 'questions').map((q) => (q.endsWith('?') ? q : `${q}?`)),
    }),
  },

  // Process 5 and 15: subtopic_prompt_1 / dive_subtopic_prompt_1 -> [model_2 generate]~ subtopics*
  subtopics: {
    compose: ({ text, canvasTopic }) => ({
      role: 'model_2',
      system: BRAINSTORM_SYSTEM,
      prompt:
        `List 5 distinct subtopics of the topic below that would be worth exploring. ` +
        `Each subtopic is a short noun phrase of at most 6 words.\n\nTopic: "${text}"${contextBlock(canvasTopic)}`,
      schema: listSchema('subtopics', 3, 6),
    }),
    validate: (out) => ({ subtopics: cleanList(out.data?.subtopics, 1, 6, 'subtopics') }),
  },

  // Process 7: abstraction_prompts_1* (three prompts) -> line_summaries_1*, summary_1, keywords_1*
  lineSummaries: {
    compose: ({ lines }) => ({
      role: 'model_2',
      system: BRAINSTORM_SYSTEM,
      prompt:
        `Summarise each of the following ${lines.length} numbered paragraphs into one short line ` +
        `(at most 12 words). Return exactly ${lines.length} lines in the same order.\n\n` +
        lines.map((l, i) => `${i + 1}. ${l}`).join('\n'),
      schema: listSchema('lines', lines.length, lines.length),
    }),
    validate: (out, { lines }) => {
      const arr = Array.isArray(out.data?.lines) ? out.data.lines.map((s) => String(s).trim()) : [];
      if (!arr.length) throw new Error('No line summaries returned');
      // enforce one summary per paragraph
      const fixed = lines.map((l, i) => arr[i] || l.split(/(?<=[.!?])\s/)[0]);
      return { lineSummaries: fixed };
    },
  },
  summary: {
    compose: ({ text }) => ({
      role: 'model_2',
      system: BRAINSTORM_SYSTEM,
      prompt: `Summarise the following text in one or two sentences (at most 40 words).\n\n"""${text}"""`,
      schema: { type: 'object', properties: { summary: { type: 'string' } }, required: ['summary'], additionalProperties: false },
    }),
    validate: (out) => ({ summary: nonEmpty(out.data?.summary, 'summary') }),
  },
  keywords: {
    compose: ({ text }) => ({
      role: 'model_2',
      system: BRAINSTORM_SYSTEM,
      prompt: `Extract 3 to 6 key words or short key phrases (1-3 words each) that capture the following text.\n\n"""${text}"""`,
      schema: listSchema('keywords', 3, 6),
    }),
    validate: (out) => ({ keywords: cleanList(out.data?.keywords, 1, 6, 'keywords') }),
  },

  // Process 14: canvas_texts_1* -> [model_2 generate]~ canvas_topic_1
  canvasTopic: {
    compose: ({ texts }) => ({
      role: 'model_2',
      system: BRAINSTORM_SYSTEM,
      prompt:
        'These are the texts on a canvas. Give the canvas a short title (2-5 words) naming the overall topic.\n\n' +
        texts.map((t) => `- ${t.slice(0, 600)}`).join('\n'),
      schema: { type: 'object', properties: { topic: { type: 'string' } }, required: ['topic'], additionalProperties: false },
    }),
    validate: (out) => ({ topic: nonEmpty(out.data?.topic, 'topic').replace(/^["']|["'.]$/g, '').slice(0, 60) }),
  },

  // Process 17: hierarchy_subtopic_prompt_1 -> [model_2 generate]~ generated_topic_1
  hierarchySubtopic: {
    compose: ({ parentTopic, existing }) => ({
      role: 'model_2',
      system: BRAINSTORM_SYSTEM,
      prompt:
        `Propose one new subtopic (at most 6 words) of "${parentTopic}" worth its own exploration canvas.` +
        (existing?.length ? ` It must differ from these existing subtopics: ${existing.join('; ')}.` : ''),
      schema: { type: 'object', properties: { topic: { type: 'string' } }, required: ['topic'], additionalProperties: false },
    }),
    validate: (out) => ({ topic: nonEmpty(out.data?.topic, 'topic').replace(/^["']|["'.]$/g, '').slice(0, 60) }),
  },
};
