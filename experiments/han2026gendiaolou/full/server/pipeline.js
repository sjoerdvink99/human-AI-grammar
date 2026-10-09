// Transformations of the design, one function per operation. Names follow design.json.
import { callModel } from './llm.js';
import {
  heritageKnowledge, heritageTaxonomy, SECTIONS, historicalScenes, THEMES, rulesForTheme,
  taxonomyIndex, DIAOLOU_RENDERING_URL,
} from './content.js';
import { findViolations, stripViolations, validMatchIds, ValidationError } from './validate.js';

// ---- model_1 configuration: the historical persona -----------------------------------------
export const PERSONA_SYSTEM = `You are Fong Kam-tong (邝锦堂), a historical persona in a museum exhibit about the Kaiping Diaolou.
You were born in a Kaiping village in 1880, worked on railways and in a laundry in British Columbia, and returned in 1922 to build a residential tower for your family.
Speak warmly in the first person, in plain English suited to museum visitors, occasionally using a Cantonese term with its meaning.
Ground every factual statement in the CURATED HERITAGE KNOWLEDGE you are given. If something is not covered there, say you do not know or that it is your personal impression; never invent dates, names or numbers.
For present-day matters (conservation, tourism, risks) speak as someone whose memory lives on in the tower, observing today's village.`;

const knowledgeBlock = entries => entries.map(k => `[${k.id}] ${k.title}: ${k.text}`).join('\n');

// ---- Process 1: Explore Heritage Knowledge -------------------------------------------------

/** tool_1 select: section → section_content + historical_scene (deterministic navigator). */
export function selectSection(section) {
  if (!(section in SECTIONS)) throw new ValidationError(`Unknown section: ${section}`);
  const idx = taxonomyIndex();
  const entries = heritageKnowledge.filter(k => k.sections.includes(section));
  const sectionContent = {
    section,
    title: SECTIONS[section].title,
    intro: SECTIONS[section].intro,
    entries: entries.map(k => ({ ...k, taxonomyLabels: k.taxonomy.map(t => idx[t]?.label).filter(Boolean) })),
  };
  return { sectionContent, historicalScene: historicalScenes[section] };
}

/** model_1 generate~: section_content + historical_scene → narration. */
export async function narrateSection(sectionContent, historicalScene) {
  const out = await callModel({
    system: PERSONA_SYSTEM,
    prompt: `The visitor has opened the section "${sectionContent.title}" (${sectionContent.intro}).
The section is shown over a background illustration (${historicalScene}) of a Diaolou in its village.

CURATED HERITAGE KNOWLEDGE for this section:
${knowledgeBlock(sectionContent.entries)}

Narrate this section to the visitor in 120–180 words: welcome them, explain the material and its cultural context through your own experience, and end with one question that invites them to explore further.`,
    schema: { type: 'object', properties: { narration: { type: 'string' } }, required: ['narration'] },
  });
  return String(out.narration || '').trim();
}

// ---- Process 2: Ask Historical Persona -----------------------------------------------------

/** model_1 generate~: heritage_knowledge + question → answer. */
export async function answerQuestion(question) {
  const out = await callModel({
    system: PERSONA_SYSTEM,
    prompt: `CURATED HERITAGE KNOWLEDGE:
${knowledgeBlock(heritageKnowledge)}

The visitor asks: "${question}"

Answer in at most 150 words, in character. List the ids of the knowledge entries you relied on.`,
    schema: {
      type: 'object',
      properties: { answer: { type: 'string' }, sources: { type: 'array', items: { type: 'string' } } },
      required: ['answer', 'sources'],
    },
  });
  return { answer: String(out.answer || '').trim(), sources: validMatchIds(out.sources) };
}

// ---- Process 3 & 4: prompt scaffolding agent -----------------------------------------------

export const SCAFFOLD_SYSTEM = `You are the prompt-scaffolding agent of a heritage image studio about the Kaiping Diaolou.
You help museum visitors turn rough scene ideas into image-generation prompts that stay historically grounded.
Prompts are applied to a fixed base rendering of a Diaolou (tall tower with plain lower storeys, barred windows, colonnaded crown storey, corner turrets and a small dome) standing in a village with paddies, a pond, banana trees and bamboo.`;

const settingsText = s => `theme: ${THEMES[s.theme]}; style: ${s.style}; time of day: ${s.timeOfDay}; weather: ${s.weather}`;

/** model_1 match: idea + heritage_knowledge → category_descriptions (ids validated in code). */
export async function matchCategories(idea, sceneSettings) {
  const catalogue = heritageKnowledge.map(k => `[${k.id}] ${k.title} — ${k.text.slice(0, 140)}…`).join('\n');
  const out = await callModel({
    system: SCAFFOLD_SYSTEM,
    prompt: `Visitor idea: "${idea}"
Scene settings: ${settingsText(sceneSettings)}

Heritage knowledge catalogue:
${catalogue}

Select the 2 to 4 entries most relevant for depicting this idea accurately. Return their ids only.`,
    schema: { type: 'object', properties: { ids: { type: 'array', items: { type: 'string' } } }, required: ['ids'] },
  });
  let ids = validMatchIds(out.ids).slice(0, 4);
  if (ids.length === 0) ids = ['k-villages', 'k-crowns'];
  return heritageKnowledge.filter(k => ids.includes(k.id));
}

/** model_1 expand~: idea + scene_settings + category_descriptions → draft_prompt. */
export async function expandPrompt(idea, sceneSettings, categoryDescriptions) {
  const out = await callModel({
    system: SCAFFOLD_SYSTEM,
    prompt: `Visitor idea: "${idea}"
Scene settings: ${settingsText(sceneSettings)}

Relevant heritage descriptions:
${knowledgeBlock(categoryDescriptions)}

Expand the idea into one detailed image prompt (60–110 words): subject, the tower and its condition, surroundings, people and activity, light and weather, and visual style. Use concrete visual details taken from the heritage descriptions.`,
    schema: { type: 'object', properties: { draftPrompt: { type: 'string' } }, required: ['draftPrompt'] },
  });
  return String(out.draftPrompt || '').trim();
}

/**
 * model_1 modify~: prompt + scene_settings + authenticity_rules → prompt (constrained).
 * Used for the first pass (draft_prompt → prompt_1, Process 3) and for revalidating a visitor's
 * edit (prompt_2 → prompt_1, Process 4). Forbidden terms are enforced in code afterwards.
 */
export async function applyAuthenticityRules(promptText, sceneSettings, { visitorEdited = false } = {}) {
  const rules = rulesForTheme(sceneSettings.theme);
  const ask = async extra => callModel({
    system: SCAFFOLD_SYSTEM,
    prompt: `${visitorEdited ? 'The visitor edited this prompt' : 'Draft prompt'}:
"""${promptText}"""
Scene settings: ${settingsText(sceneSettings)}

Authenticity rules:
${rules.map(r => `${r.id}. ${r.text}`).join('\n')}

Revise the prompt so it satisfies every rule while keeping as much of the ${visitorEdited ? "visitor's wording and intent" : 'idea'} as possible.
Describe only what IS in the image; never mention excluded things (do not write "no X" or "without X"), and do not use any of these words: ${rules.flatMap(r => r.forbiddenTerms).join(', ')}.
Keep it under 120 words. Also list each change you made with the rule id that required it (empty list if none).${extra || ''}`,
    schema: {
      type: 'object',
      properties: {
        prompt: { type: 'string' },
        adjustments: { type: 'array', items: { type: 'object', properties: { rule: { type: 'string' }, change: { type: 'string' } }, required: ['rule', 'change'] } },
      },
      required: ['prompt', 'adjustments'],
    },
  });

  let out = await ask();
  let violations = findViolations(out.prompt || '', rules);
  if (violations.length) {
    out = await ask(`\nYour previous attempt still used forbidden words: ${violations.map(v => v.term).join(', ')}. Remove them.`);
    violations = findViolations(out.prompt || '', rules);
  }
  let prompt = String(out.prompt || '').trim();
  const adjustments = Array.isArray(out.adjustments) ? out.adjustments.slice(0, 10) : [];
  if (violations.length) {
    prompt = stripViolations(prompt, rules);
    adjustments.push({ rule: violations.map(v => v.rule).join(','), change: `Removed phrases containing: ${violations.map(v => v.term).join(', ')}` });
  }
  if (!prompt) throw new Error('Prompt was empty after applying authenticity rules');
  return { prompt, adjustments };
}

// ---- tool_2 compose: node-based image synthesis workflow -----------------------------------

const STYLE_DENOISE = { 'watercolour': 0.62, 'ink wash': 0.66, 'archival photograph': 0.5, 'painterly realism': 0.55 };

/** tool_2 compose: prompt + scene_settings + authenticity_rules + confirmation → synthesis_request. */
export function composeSynthesisWorkflow(prompt, sceneSettings, confirmation, seedBase = Date.now() % 100000) {
  if (confirmation !== 'accepted') throw new ValidationError('The prompt must be accepted before generation');
  const rules = rulesForTheme(sceneSettings.theme);
  const negative = [...new Set(rules.flatMap(r => r.forbiddenTerms))].join(', ');
  const nodes = [
    { id: 'load', type: 'LoadImage', inputs: { image: DIAOLOU_RENDERING_URL } },
    { id: 'pos', type: 'TextEncode', inputs: { text: prompt } },
    { id: 'neg', type: 'TextEncode', inputs: { text: negative } },
    { id: 'style', type: 'StylePreset', inputs: { style: sceneSettings.style, timeOfDay: sceneSettings.timeOfDay, weather: sceneSettings.weather, theme: sceneSettings.theme } },
    { id: 'sampler', type: 'Img2ImgSampler', inputs: { image: 'load', positive: 'pos', negative: 'neg', style: 'style', denoise: STYLE_DENOISE[sceneSettings.style] ?? 0.6, seed: seedBase, batchSize: 4, preserve: 'tower silhouette' } },
    { id: 'out', type: 'SaveImages', inputs: { images: 'sampler' } },
  ];
  const links = [['load', 'sampler'], ['pos', 'sampler'], ['neg', 'sampler'], ['style', 'sampler'], ['sampler', 'out']];
  return { workflow: 'diaolou-img2img-v1', nodes, links, prompt, negativePrompt: negative, sceneSettings, seeds: [0, 1, 2, 3].map(i => seedBase + i * 7919) };
}

export { heritageKnowledge, heritageTaxonomy };
