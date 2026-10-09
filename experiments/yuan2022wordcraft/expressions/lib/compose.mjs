// [tool compose] steps: deterministic prompt builders. Each takes only the
// representations of the state preceding it in the design and returns a *_prompt.

export const SYSTEM_PROMPT =
  'You are a creative-writing collaborator embedded in a story editor. ' +
  'You write fiction prose that matches the existing story\'s voice, tense, point of view and tone. ' +
  'Never add commentary, headings, quotation marks around your answer, or notes to the writer unless explicitly asked. ' +
  'Respond only with the requested JSON.';

const BEFORE_LIMIT = 8000;
const AFTER_LIMIT = 2000;

function tail(text, n) { return text.length > n ? '…' + text.slice(-n) : text; }
function head(text, n) { return text.length > n ? text.slice(0, n) + '…' : text; }

export function checkSpan(story, span) {
  if (!span || !Number.isInteger(span.start) || !Number.isInteger(span.end)) throw new Error('A text selection is required');
  if (span.start < 0 || span.end > story.length || span.start >= span.end) throw new Error('Selection is outside the story');
  if (!story.slice(span.start, span.end).trim()) throw new Error('Selection is empty');
}

function markedStory(story, span, tag) {
  return tail(story.slice(0, span.start), BEFORE_LIMIT) +
    `<${tag}>` + story.slice(span.start, span.end) + `</${tag}>` +
    head(story.slice(span.end), AFTER_LIMIT);
}

// Process 1: writing_prompt_1 -> seed_prompt_1
export function composeSeedPrompt(writingPrompt) {
  if (!writingPrompt?.trim()) throw new Error('Writing prompt is empty');
  return `A writer wants to start a new story from this premise:\n\n<premise>\n${writingPrompt.trim()}\n</premise>\n\n` +
    'Write the opening of the story: one or two paragraphs (about 120–200 words) that establish character, setting and a hook. ' +
    'Return it in the field "opening".';
}

// Process 2: story_1 + cursor_1 -> continuation_prompt_1
export function composeContinuationPrompt(story, cursor, n = 3) {
  if (!Number.isInteger(cursor) || cursor < 0 || cursor > story.length) throw new Error('Cursor is outside the story');
  const before = tail(story.slice(0, cursor), BEFORE_LIMIT);
  const after = head(story.slice(cursor), AFTER_LIMIT);
  return `Here is a story in progress. The writer's cursor is at <cursor/>.\n\n<story>\n${before}<cursor/>${after}\n</story>\n\n` +
    `Write ${n} different possible continuations to insert at the cursor. Each should be 1–3 sentences, ` +
    'flow naturally from the text right before the cursor' + (after.trim() ? ' and lead plausibly into the text after it' : '') + '. ' +
    'Make the options meaningfully different from each other. Do not repeat text already in the story. ' +
    'Include a leading space or newline only if needed to join with the preceding text. Return them in "continuations".';
}

// Process 3: story_1 + replacement_span_1 -> replacement_prompt_1
export function composeReplacementPrompt(story, span, n = 3) {
  checkSpan(story, span);
  return `Here is a story in progress. The writer has selected the passage marked <replace>…</replace>.\n\n<story>\n${markedStory(story, span, 'replace')}\n</story>\n\n` +
    `Write ${n} alternative passages that could replace the selected text. Each should be about the same length, ` +
    'fit seamlessly with the surrounding text, and differ from the original and from each other in wording or content. ' +
    'Return only the replacement text (not the surrounding story) in "alternatives".';
}

// Process 5: story_1 + elaboration_span_1 -> elaboration_prompt_1
export function composeElaborationPrompt(story, span, n = 3) {
  checkSpan(story, span);
  return `Here is a story in progress. The writer has selected the passage marked <elaborate>…</elaborate>.\n\n<story>\n${markedStory(story, span, 'elaborate')}\n</story>\n\n` +
    `Write ${n} elaborated versions of the selected passage. Each should keep what the passage says but expand it ` +
    'with more concrete detail — sensory description, action, interiority or dialogue — to roughly two to three times its length. ' +
    'Each version replaces the selected passage, so it must fit with the surrounding text. Return them in "elaborations".';
}

// Process 6: story_1 + rewrite_span_1 + style_request_1 -> rewrite_prompt_1
export function composeRewritePrompt(story, span, styleRequest, n = 3) {
  checkSpan(story, span);
  if (!styleRequest?.trim()) throw new Error('Describe how to rewrite the selection');
  return `Here is a story in progress. The writer has selected the passage marked <rewrite>…</rewrite>.\n\n<story>\n${markedStory(story, span, 'rewrite')}\n</story>\n\n` +
    `The writer asks to rewrite the selected passage as follows:\n<request>\n${styleRequest.trim()}\n</request>\n\n` +
    `Write ${n} different rewrites of the selected passage that follow the request while keeping it consistent with the surrounding story. ` +
    'Return only the rewritten passage text in "rewrites".';
}

// Process 7: story_1 + custom_request_1 -> custom_prompt_1
export function composeCustomPrompt(story, customRequest) {
  if (!customRequest?.trim()) throw new Error('Request is empty');
  return `Here is a story in progress.\n\n<story>\n${tail(story, BEFORE_LIMIT + AFTER_LIMIT)}\n</story>\n\n` +
    `The writer makes this request:\n<request>\n${customRequest.trim()}\n</request>\n\n` +
    'Fulfil the request. If it asks for story text, write prose that fits the story. Return the result in "output".';
}

// Process 8 (first compose): story_1 -> meta_prompt_1
export function composeMetaPrompt(story, n = 4) {
  return `Here is a story in progress.\n\n<story>\n${tail(story, BEFORE_LIMIT + AFTER_LIMIT)}\n</story>\n\n` +
    `Suggest ${n} short, specific requests (each under 15 words, phrased as an instruction to a writing assistant) ` +
    'that this writer might find useful right now, such as describing a character, introducing a complication, ' +
    'or suggesting what happens next. Make them specific to this story and varied. Return them in "requests".';
}

// Process 8 (second compose): story_1 + suggested_request_1 -> followup_prompt_1
export function composeFollowupPrompt(story, suggestedRequest) {
  return composeCustomPrompt(story, suggestedRequest);
}
