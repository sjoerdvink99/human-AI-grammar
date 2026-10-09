// Language-model agents (model_1 … model_5). One prompt per design operation; each prompt is built
// only from the representations present in the state that precedes the operation.
import { z } from 'zod';
import { callModelJson, callModel } from './llm.ts';
import {
  CONTEXT_KEYS,
  EDITING_METHODS,
  EDITING_METHOD_LABELS,
  type ContextKey,
  type ContextRecord,
  type ContextSelection,
  type EditingMethod,
  type Preferences,
  type RelevanceVector,
} from '../shared/types.ts';

// ---------- distinct model roles (separate system prompts) ----------
const SYS = {
  model_1:
    'You are the Context Selector of a mobile image co-creation assistant. You judge which pieces of the user\'s current context (time, location, weather, screen content, facial expression, music) are relevant for inspiring a picture. You never invent context that is not given.',
  model_2:
    'You are the Topic Agent of a mobile image co-creation assistant. You propose and elaborate creative painting themes grounded in the user\'s context. Themes are short, vivid, and concrete enough to paint.',
  model_3:
    'You are the Artist Agent of a mobile image co-creation assistant. You turn themes into detailed visual descriptions (subject, composition, palette, lighting, style, mood) and give practical creative advice. Write in plain prose, second person is fine, no markdown headings.',
  model_4:
    'You are the Tool Manager of a mobile image co-creation assistant. You translate creative descriptions into precise prompts for image generation and image editing models, and choose the right editing method for a request.',
  model_5:
    'You are the Personalization Agent of a mobile image co-creation assistant. You read co-creation conversations and summarise the user\'s lasting preferences for subjects, styles and themes.',
} as const;

const fmtContext = (c: ContextRecord) =>
  CONTEXT_KEYS.filter((k) => c[k]).map((k) => `- ${k}: ${c[k]}`).join('\n') || '(no context available)';

const fmtPrefs = (p: Preferences) =>
  `subjects: ${p.subjects.join(', ') || '-'}\nstyles: ${p.styles.join(', ') || '-'}\nthemes: ${p.themes.join(', ') || '-'}\nsummary: ${p.summary}`;

const keysOf = (c: ContextRecord) => CONTEXT_KEYS.filter((k) => c[k]);

// ---------- model_1 assign: context → standard_vector + vice_vector ----------
const vectorSchema = z.record(z.string(), z.number());
export async function assignRelevance(input: {
  request?: string;
  context: ContextRecord;
  photo_description?: string;
}): Promise<{ standard_vector: RelevanceVector; vice_vector: RelevanceVector }> {
  const keys = keysOf(input.context);
  const out = await callModelJson(
    {
      actor: 'model_1 assign',
      system: SYS.model_1,
      prompt: `${input.request ? `User request: ${input.request}\n` : ''}${
        input.photo_description ? `Photo the user uploaded: ${input.photo_description}\n` : ''
      }Context items:\n${fmtContext(input.context)}

Score every context item from 0 to 1 twice:
- "standard_vector": how relevant the item is for the most typical, expected painting idea right now.
- "vice_vector": how relevant the item is for a less obvious, surprising alternative idea.
Return {"standard_vector": {${keys.map((k) => `"${k}": number`).join(', ')}}, "vice_vector": {same keys}}.`,
    },
    z.object({ standard_vector: vectorSchema, vice_vector: vectorSchema }),
  );
  const clamp = (v: Record<string, number>): RelevanceVector =>
    Object.fromEntries(keys.map((k) => [k, Math.max(0, Math.min(1, Number(v[k] ?? 0)))]));
  return { standard_vector: clamp(out.standard_vector), vice_vector: clamp(out.vice_vector) };
}

// ---------- model_1 select: (vectors | preferences) → selected_context (+ alternate_context) ----------
export async function selectContext(input: {
  kind: 'default' | 'photo' | 'future';
  request?: string;
  context: ContextRecord;
  standard_vector?: RelevanceVector;
  vice_vector?: RelevanceVector;
  photo_description?: string;
  preferences?: Preferences;
}): Promise<{ selected_context: ContextSelection; alternate_context?: ContextSelection }> {
  const keys = keysOf(input.context);
  const wantAlternate = input.kind === 'default';
  const parts = [
    input.request ? `User request: ${input.request}` : '',
    input.photo_description ? `Photo the user uploaded: ${input.photo_description}` : '',
    input.preferences ? `Stored user preferences:\n${fmtPrefs(input.preferences)}` : '',
    `Context items:\n${fmtContext(input.context)}`,
    input.standard_vector ? `standard_vector (typical relevance): ${JSON.stringify(input.standard_vector)}` : '',
    input.vice_vector ? `vice_vector (alternative relevance): ${JSON.stringify(input.vice_vector)}` : '',
    `Choose the context items that matter for the next painting suggestion${
      input.preferences ? ', taking the stored preferences into account' : ''
    }. Select 1–3 keys for "selected" (most relevant${input.standard_vector ? ', guided by standard_vector' : ''})${
      wantAlternate ? ' and 1–2 keys for "alternate" (for a less obvious idea, guided by vice_vector)' : ''
    }. Only use these keys: ${keys.join(', ')}.
Return {"selected": [keys]${wantAlternate ? ', "alternate": [keys]' : ''}}.`,
  ].filter(Boolean);
  const out = await callModelJson(
    { actor: 'model_1 select', system: SYS.model_1, prompt: parts.join('\n\n') },
    z.object({ selected: z.array(z.string()), alternate: z.array(z.string()).optional() }),
    (v) => (v.selected.filter((k) => keys.includes(k as ContextKey)).length === 0 && keys.length ? 'selected must contain at least one valid key' : null),
  );
  // Enforce: selections only refer into the collected context.
  const pick = (ks: string[] = []): ContextSelection =>
    Object.fromEntries(ks.filter((k): k is ContextKey => keys.includes(k as ContextKey)).map((k) => [k, input.context[k]]));
  return wantAlternate
    ? { selected_context: pick(out.selected), alternate_context: pick(out.alternate) }
    : { selected_context: pick(out.selected) };
}

// ---------- model_2 generate: → themes / photo_suggestions / future_themes (exactly 3) ----------
export async function generateThemes(input: {
  kind: 'default' | 'photo' | 'future';
  request?: string;
  selected_context: ContextSelection;
  alternate_context?: ContextSelection;
  photo_description?: string;
  preferences?: Preferences;
}): Promise<string[]> {
  let task: string;
  if (input.kind === 'photo') {
    task = `The user uploaded a photo and wants ideas for creatively adapting it.
Photo: ${input.photo_description}
Relevant context:\n${fmtContext(input.selected_context)}
Propose exactly 3 creative adaptations of this photo (things to add, change or restyle), each one sentence.`;
  } else if (input.kind === 'future') {
    task = `A returning user asks for painting ideas.${input.request ? `\nRequest: ${input.request}` : ''}
Their preferences from earlier conversations:\n${fmtPrefs(input.preferences!)}
Relevant current context:\n${fmtContext(input.selected_context)}
Propose exactly 3 personalized painting themes that fit both their preferences and the current context, each a short title plus one sentence.`;
  } else {
    task = `The user asks for painting ideas.${input.request ? `\nRequest: ${input.request}` : ''}
Relevant context (typical):\n${fmtContext(input.selected_context)}
Context for an alternative idea:\n${fmtContext(input.alternate_context ?? {})}
Propose exactly 3 painting themes: two grounded in the typical context, and the third a less obvious alternative grounded in the alternative context. Each is a short title plus one sentence, formatted "Title — sentence".`;
  }
  const out = await callModelJson(
    { actor: 'model_2 generate', system: SYS.model_2, prompt: `${task}\nReturn {"themes": [string, string, string]}.` },
    z.object({ themes: z.array(z.string().min(3)) }),
    (v) => (v.themes.length !== 3 ? `expected exactly 3 themes, got ${v.themes.length}` : null),
  );
  return out.themes.map((t) => t.trim());
}

// ---------- model_2 expand: topic → topic_idea ----------
export async function expandTopic(topic: string): Promise<string> {
  return (
    await callModel({
      actor: 'model_2 expand',
      system: SYS.model_2,
      prompt: `The user chose this theme: "${topic}".\nElaborate it into a richer theme in 2–3 sentences: what the scene is about, its story and its mood. Plain text only.`,
    })
  ).trim();
}

// ---------- model_3 expand: → image_ideation / revision_idea / photo_ideation / future_ideation ----------
export async function artistExpand(input: {
  kind: 'image' | 'revision' | 'photo' | 'future';
  topic_idea?: string;
  image_svg?: string;
  edit_instruction?: string;
  photo_description?: string;
  photo_topic?: string;
  future_topic?: string;
  preferences?: Preferences;
}): Promise<string> {
  let prompt: string;
  switch (input.kind) {
    case 'image':
      prompt = `Theme: ${input.topic_idea}\nDevelop a detailed creative description of the image to paint: subject, composition, palette, lighting, style and mood. 4–6 sentences.`;
      break;
    case 'revision':
      prompt = `Current image (SVG source):\n${truncate(input.image_svg, 12000)}\n\nThe user's edit instruction: "${input.edit_instruction}"\nWrite a revised description of the image after this edit in 2–4 sentences: say precisely what changes and what stays the same.`;
      break;
    case 'photo':
      prompt = `Photo: ${input.photo_description}\nChosen adaptation: ${input.photo_topic}\nDescribe in 3–4 sentences exactly how the photo should look after this adaptation: what to add or change, where, and in which style; keep the rest of the photo.`;
      break;
    case 'future':
      prompt = `User preferences:\n${fmtPrefs(input.preferences!)}\nChosen personalized theme: ${input.future_topic}\nDevelop a detailed image idea for this theme that reflects the preferences: subject, composition, palette, lighting, style and mood. 4–6 sentences.`;
      break;
  }
  return (await callModel({ actor: `model_3 expand (${input.kind})`, system: SYS.model_3, prompt })).trim();
}

// ---------- model_4 translate: image_ideation + paint_request → positive_prompt + negative_prompt ----------
export async function toDiffusionPrompts(input: { image_ideation: string; paint_request: string }) {
  return callModelJson(
    {
      actor: 'model_4 translate (diffusion)',
      system: SYS.model_4,
      prompt: `Image description:\n${input.image_ideation}\n\nUser's paint request: "${input.paint_request}"\n\nWrite a diffusion-model prompt pair. "positive_prompt": comma-separated keywords and phrases describing subject, composition, style, palette, lighting (max ~60 words), honouring the paint request. "negative_prompt": comma-separated things to avoid.\nReturn {"positive_prompt": string, "negative_prompt": string}.`,
    },
    z.object({ positive_prompt: z.string().min(3), negative_prompt: z.string() }),
  );
}

// ---------- model_4 select: revision_idea → editing_model ----------
export async function selectEditingMethod(input: { idea: string; image_kind: 'generated' | 'photo' }): Promise<EditingMethod> {
  const out = await callModelJson(
    {
      actor: 'model_4 select',
      system: SYS.model_4,
      prompt: `An ${input.image_kind === 'photo' ? 'uploaded photo' : 'generated image'} must be changed as follows:\n${input.idea}\n\nChoose the single most suitable editing method:\n${EDITING_METHODS.map((m) => `- ${m}: ${EDITING_METHOD_LABELS[m]}`).join('\n')}\nReturn {"method": one of the ids}.`,
    },
    z.object({ method: z.enum(EDITING_METHODS) }),
  );
  return out.method;
}

// ---------- model_4 translate: idea + editing_model → edit_prompt ----------
export async function toEditPrompt(input: { idea: string; method: EditingMethod }): Promise<string> {
  const out = await callModelJson(
    {
      actor: 'model_4 translate (edit)',
      system: SYS.model_4,
      prompt: `Editing method: ${input.method} (${EDITING_METHOD_LABELS[input.method]})\nIntended change:\n${input.idea}\n\nWrite the prompt for this editing method: a concise imperative instruction (max ~40 words) naming exactly what to change, where, and how; for inpainting also name the region (e.g. "lower-left corner"). Return {"edit_prompt": string}.`,
    },
    z.object({ edit_prompt: z.string().min(3) }),
  );
  return out.edit_prompt;
}

// ---------- model_3 generate: image + image_caption + advice_request → suggestions ----------
export async function generateAdvice(input: { image_svg: string; image_caption?: string; advice_request: string }) {
  const out = await callModelJson(
    {
      actor: 'model_3 generate (advice)',
      system: SYS.model_3,
      prompt: `Current image (SVG source):\n${truncate(input.image_svg, 12000)}\n${input.image_caption ? `Caption: ${input.image_caption}\n` : ''}User asks: "${input.advice_request}"\n\nPropose 3–5 concrete additions or changes that would improve the image. Do not apply them. Each is one sentence starting with a verb.\nReturn {"suggestions": [string]}.`,
    },
    z.object({ suggestions: z.array(z.string()).min(1).max(6) }),
  );
  return out.suggestions;
}

// ---------- model_5 extract: conversation_history → preferences ----------
export async function extractPreferences(conversation_history: string, previous?: Preferences | null): Promise<Preferences> {
  const out = await callModelJson(
    {
      actor: 'model_5 extract',
      system: SYS.model_5,
      prompt: `${previous ? `Previously stored preferences (merge, keep what still holds):\n${fmtPrefs(previous)}\n\n` : ''}Conversation:\n${truncate(conversation_history, 20000)}\n\nSummarise the user's preferences. Return {"subjects": [short strings], "styles": [short strings], "themes": [short strings], "summary": one or two sentences}. Use at most 6 items per list; only include what the conversation supports.`,
    },
    z.object({ subjects: z.array(z.string()), styles: z.array(z.string()), themes: z.array(z.string()), summary: z.string() }),
  );
  return { ...out, subjects: out.subjects.slice(0, 6), styles: out.styles.slice(0, 6), themes: out.themes.slice(0, 6) };
}

function truncate(s: string | undefined, n: number) {
  if (!s) return '';
  return s.length > n ? s.slice(0, n) + '…(truncated)' : s;
}
