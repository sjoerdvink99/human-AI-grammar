// One function (and one prompt) per model operation in design.json.
// Each prompt is built only from the representations in the state preceding that step.
import { callModel } from './llm.js';
import { outputs, ValidationError, THEMES } from './schemas.js';

/** Call a model, validate its output; one retry with the validation error appended. */
async function run(role, op, prompt, validate = outputs[op]) {
  const full = `OPERATION: ${op}\n\n${prompt}`;
  let lastErr;
  for (let attempt = 0; attempt < 2; attempt++) {
    const p = attempt === 0 ? full : `${full}\n\nYour previous reply was invalid (${lastErr.message}). Reply again with valid JSON exactly in the requested shape.`;
    try {
      return validate(await callModel(role, p));
    } catch (e) {
      if (!(e instanceof ValidationError) && !/JSON/.test(e.message)) throw e;
      lastErr = e;
    }
  }
  throw new ValidationError(`Model output invalid after retry: ${lastErr.message}`);
}

const list = (xs) => xs.map((x) => `- ${x}`).join('\n');
const themesLine = (themes) => (themes.length ? themes.join(', ') : '(none chosen)');
const svgDigest = (img) => `alt: ${img.alt || '(none)'}\nSVG source (truncated):\n${img.svg.slice(0, 3500)}`;

// P1.1  r1 -> [model_1 modify]~ -> r2
export const adaptSource = ({ sourceText }) => run('model_1', 'adapt', `
A parent has pasted a piece of text. Rewrite it as a short, child-friendly STORY SEED (60–140 words) that keeps the
real people, places and events but tells them simply, in the present or past tense, suitable for ages 3–8.
Remove anything frightening, violent or inappropriate for young children.

TEXT:
"""${sourceText}"""

Reply as {"storySeed": "..."}`);

// P1.2  r2 -> [model_1 extract] -> r3*
export const extractElements = ({ storySeed }) => run('model_1', 'extract', `
List the 6–10 most story-worthy ELEMENTS that literally appear in this story seed: characters, animals, objects, places
and actions. Each element is 1–3 words a child can recognise. Do not invent elements that are not in the text.

STORY SEED:
"""${storySeed}"""

Reply as {"elements": ["...", "..."]}`);

// P2.1  r2 + r4* + r5* + r6 + r7 -> [model_1 generate]~ -> r8*
export const generateIdeas = ({ storySeed, pickedElements, themes, hero, setting }) => run('model_1', 'ideas', `
Propose 3 different STORY IDEAS for a picture book. Each must star the main character, happen in the setting,
use the elements the child picked and carry the chosen themes. Make the three ideas clearly different from each other.

STORY SEED:
"""${storySeed}"""
ELEMENTS THE CHILD PICKED:
${list(pickedElements)}
THEMES: ${themesLine(themes)}
MAIN CHARACTER: ${hero}
SETTING: ${setting}

Reply as {"ideas": [{"title": "short catchy title", "idea": "2–3 sentence premise"}, ...]}`);

// P2.4  r2 + r5* + r9* + r10 -> [model_1 generate]~ -> r11
export const generateOutline = ({ storySeed, themes, pickedIdeas, direction }) => run('model_1', 'outline', `
Write a STORY OUTLINE for a picture book that combines the ideas the child chose and follows the parent's direction.
Also describe exactly how the main character LOOKS (species/person, colours, clothing, distinguishing features) so an
illustrator can draw them consistently.

STORY SEED:
"""${storySeed}"""
THEMES: ${themesLine(themes)}
IDEAS THE CHILD CHOSE:
${list(pickedIdeas.map((i) => `${i.title}: ${i.idea}`))}
PARENT'S DIRECTION:
"""${direction}"""

Reply as {"title": "...", "heroLook": "...", "outline": ["beat 1", "beat 2", ... 4–8 beats]}`);

const outlineText = (o) => `Title: ${o.title}\nMain character looks like: ${o.heroLook}\nBeats:\n${list(o.outline)}`;

// P2.5  r2 + r5* + r10 + r11 -> [model_1 expand]~ -> r12
export const expandImagePrompt = ({ storySeed, themes, direction, outline }) => run('model_1', 'image_prompt', `
Expand this story outline into ONE detailed ILLUSTRATION PROMPT for the book's cover picture showing the main character
in the story's setting. Specify subject, pose, setting, colour palette, mood and a simple flat children's-book style.
Keep it under 120 words.

STORY SEED:
"""${storySeed}"""
THEMES: ${themesLine(themes)}
PARENT'S DIRECTION: ${direction}
OUTLINE:
${outlineText(outline)}

Reply as {"imagePrompt": "..."}`);

// P2.6 / P3.3 / P5.3  instruction -> [model_2 generate]~ -> visual
const VARIATIONS = [
  'Composition: main subject large and centred.',
  'Composition: wide scene, subject a little off-centre, more background detail.',
  'Composition: close-up, friendly face, playful angle.',
];
export const illustrate = ({ imagePrompt, variation = 0 }) => run('model_2', 'illustrate', `
Draw this picture-book illustration as a single self-contained SVG.

ILLUSTRATION PROMPT:
"""${imagePrompt}"""
${VARIATIONS[variation % VARIATIONS.length]}

Rules: viewBox="0 0 400 300"; flat shapes, bold friendly colours, a filled background; no text, no <script>,
no external images or fonts, no <foreignObject>; under 12000 characters.

Reply as {"svg": "<svg ...>...</svg>", "alt": "one-sentence description of the picture"}`);

// P3.2  r12 + r13* + r14 -> [model_1 modify]~ -> r12_2
export const reviseImagePrompt = ({ imagePrompt, images, feedback }) => run('model_1', 'revise_prompt', `
A parent looked at the illustrations generated from this prompt and gave feedback. Rewrite the ILLUSTRATION PROMPT so
the next pictures address the feedback, keeping everything the feedback does not mention. Keep it under 140 words.

CURRENT PROMPT:
"""${imagePrompt}"""
CURRENT PICTURES:
${images.map((img, i) => `#${i + 1}\n${svgDigest(img)}`).join('\n\n')}
PARENT'S FEEDBACK:
"""${feedback}"""

Reply as {"imagePrompt": "...", "changes": "one sentence on what changed"}`);

// P4.2  r15 + r2 + r5* + r10 + r11 -> [model_1 generate]~ -> r16
export const writeStory = ({ chosenImage, storySeed, themes, direction, outline }) => run('model_1', 'story', `
Write the full PICTURE-BOOK STORY. Follow the outline and the parent's direction, carry the themes, and describe the main
character so that it matches the cover picture the child chose. 200–450 words, short sentences, read-aloud rhythm,
gentle ending. Split it into paragraphs.

COVER PICTURE THE CHILD CHOSE:
${svgDigest(chosenImage)}
STORY SEED:
"""${storySeed}"""
THEMES: ${themesLine(themes)}
PARENT'S DIRECTION: ${direction}
OUTLINE:
${outlineText(outline)}

Reply as {"title": "...", "paragraphs": ["...", "..."]}`);

const storyText = (s) => `${s.title}\n\n${s.paragraphs.join('\n\n')}`;

// P5.1  r16 -> [model_1 decompose]~ -> r20*
export const decomposePages = ({ story }) => run('model_1', 'pages', `
Split this story into 4–8 PICTURE-BOOK PAGES. Each page holds 1–4 sentences of the story's own text (you may lightly trim
but not add plot) and is a moment that can be illustrated. Do not include the title as a page.

STORY:
"""${storyText(story)}"""

Reply as {"pages": ["page 1 text", "page 2 text", ...]}`);

// P5.2  r20* -> [model_1 expand]~ -> r21*
export const expandPagePrompts = ({ pages }) => run('model_1', 'page_prompts', `
Write one ILLUSTRATION PROMPT per page below (exactly ${pages.length}). Each prompt describes what to draw for that page:
characters (describe them identically on every page for consistency), action, setting, colours, mood, flat
children's-book style. Under 90 words each. Infer the characters' look from the pages themselves.

PAGES:
${pages.map((p, i) => `Page ${i + 1}: ${p}`).join('\n')}

Reply as {"prompts": ["prompt for page 1", ...]}`, (o) => outputs.page_prompts(o, pages.length));

export { THEMES };
