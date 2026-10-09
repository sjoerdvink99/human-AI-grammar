// One function per [model …] step in design.json. Each builds its prompt only from the
// representations in the preceding state and validates the generative output.
import { callModel } from './model.js';
import {
  stripFences,
  extractSvg,
  composeLocalizedPrompt,
  composeReferentialPrompt,
  composeGlobalPrompt,
  composeImagePrompt,
  composeImageEditPrompt,
  composeDrawPrompt,
} from '../shared/tools.js';

const WRITER =
  'You are a careful writing assistant embedded in a document editor. You output only the requested text, never explanations, preambles, or Markdown code fences.';
const ILLUSTRATOR =
  'You are an SVG illustrator embedded in a drawing editor. You output only valid, standalone SVG markup (xmlns="http://www.w3.org/2000/svg"), never explanations or code fences.';

function req(v, name) {
  if (typeof v !== 'string' || !v.trim()) throw new HttpError(400, `${name} is required`);
  return v;
}

export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function nonEmpty(s, what) {
  const t = stripFences(s).trim();
  if (!t) throw new Error(`Model returned an empty ${what}`);
  return t;
}

// P1 [model generate]~ : text_instruction_1 -> text_1
export async function generateText({ text_instruction }) {
  req(text_instruction, 'text_instruction');
  const out = await callModel({
    system: WRITER,
    prompt: `Write a document according to this request:\n\n${text_instruction.trim()}\n\nReturn only the document text (light Markdown such as # headings is allowed).`,
  });
  return { text: nonEmpty(out, 'document') + '\n' };
}

// P2 [model modify]~ : text_1 + localized_prompt_1 -> text_1 + replacement_1
export async function modifySpan({ text, span, local_instruction }) {
  req(text, 'text');
  req(local_instruction, 'local_instruction');
  let localized_prompt;
  try {
    localized_prompt = composeLocalizedPrompt(text, span, local_instruction);
  } catch (e) {
    throw new HttpError(400, e.message);
  }
  const out = await callModel({ system: WRITER, prompt: localized_prompt });
  // Keep leading/trailing whitespace of the original span so the splice stays seamless.
  const lead = span.text.match(/^\s*/)[0];
  const trail = span.text.match(/\s*$/)[0];
  const replacement = lead + nonEmpty(out, 'replacement').replaceAll('⟦', '').replaceAll('⟧', '') + trail;
  return { localized_prompt, replacement };
}

// P3 [model modify]~ : text_2 + referential_prompt_1 -> text_3
export async function modifyWithReferents({ text, reference_instruction, referents }) {
  req(text, 'text');
  req(reference_instruction, 'reference_instruction');
  let referential_prompt;
  try {
    referential_prompt = composeReferentialPrompt(text, reference_instruction, referents);
  } catch (e) {
    throw new HttpError(400, e.message);
  }
  const out = await callModel({ system: WRITER, prompt: referential_prompt });
  return { referential_prompt, text: nonEmpty(out, 'document') + '\n' };
}

// P4 [model modify]~ : text_3 + global_instruction_1 -> text_4
export async function modifyGlobal({ text, global_instruction }) {
  req(text, 'text');
  req(global_instruction, 'global_instruction');
  const out = await callModel({ system: WRITER, prompt: composeGlobalPrompt(text, global_instruction) });
  return { text: nonEmpty(out, 'document') + '\n' };
}

// P6 [model generate]~ : image_instruction_1 -> svg_1
export async function generateSvg({ image_instruction }) {
  req(image_instruction, 'image_instruction');
  const out = await callModel({ system: ILLUSTRATOR, prompt: composeImagePrompt(image_instruction) });
  return { svg: extractSvg(out) };
}

// P7 [model modify]~ : svg_2 + image_edit_prompt_1 -> svg_3
export async function modifySvgShapes({ svg, shapes, image_edit_instruction }) {
  req(svg, 'svg');
  req(image_edit_instruction, 'image_edit_instruction');
  let image_edit_prompt;
  try {
    image_edit_prompt = composeImageEditPrompt(svg, shapes, image_edit_instruction);
  } catch (e) {
    throw new HttpError(400, e.message);
  }
  const out = await callModel({ system: ILLUSTRATOR, prompt: image_edit_prompt });
  return { image_edit_prompt, svg: extractSvg(out) };
}

// P8 [model modify]~ : svg_3 + draw_instruction_1 + svg_prompt_1 -> svg_4
// P9 [model modify]~ : svg_4 + command_1 + reused_prompt_1 -> svg_5
export async function drawAtLocations({ svg, instruction, locations }) {
  req(svg, 'svg');
  req(instruction, 'instruction');
  let prompt;
  try {
    prompt = composeDrawPrompt(svg, instruction, locations);
  } catch (e) {
    throw new HttpError(400, e.message);
  }
  const out = await callModel({ system: ILLUSTRATOR, prompt });
  return { prompt, svg: extractSvg(out) };
}
