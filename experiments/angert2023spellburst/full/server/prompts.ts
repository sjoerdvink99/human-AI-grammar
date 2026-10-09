/**
 * tool_1 compose steps: each builds a request (…_request) for exactly one model operation,
 * using only the representations present in the preceding state of the design.
 */

const P5_RULES = `Rules for the sketch code:
- It is a complete p5.js (version 1.x) sketch in global mode with setup() and draw() functions.
- Use only p5.js and plain JavaScript; no external assets, files, fonts, images, or network requests.
- Call createCanvas(400, 400) in setup() unless the source sketch uses a different size; keep the same size as the source.
- Keep tunable numeric parameters as top-level global declarations near the top, e.g. "let speed = 2; // rotation speed".`;

const CODE_OUTPUT = `Return ONLY the complete JavaScript code of the sketch, with no explanation and no markdown fences.`;

/** Label sketches by their titles so model output can refer to them unambiguously. */
export function sketchNames(count: number, names: unknown): string[] {
  const given = Array.isArray(names) ? names.map((n) => String(n)) : [];
  const out: string[] = [];
  for (let i = 0; i < count; i++) {
    let n = (given[i] || '').trim() || `Sketch ${String.fromCharCode(65 + i)}`;
    if (out.includes(n)) n = `${n} (${String.fromCharCode(65 + i)})`;
    out.push(n);
  }
  return out;
}

function labelled(codes: string[], names: string[]) {
  return codes.map((c, i) => fence(c, `sketch "${names[i]}"`)).join('\n\n');
}

function fence(code: string, label = 'sketch.js') {
  return `--- ${label} ---\n${code}\n--- end ${label} ---`;
}

/** modification_request (process 2), comparison_modification_request (13), regeneration_request (14). */
export function modificationRequest(sourceCode: string, prompt: string): string {
  return `You are a creative-coding assistant modifying an artist's p5.js sketch.

Current sketch:
${fence(sourceCode)}

The artist's requested change:
"${prompt}"

Modify the sketch so it realizes the requested change while preserving everything the request does not ask to change.
${P5_RULES}
${CODE_OUTPUT}`;
}

/** autocomplete_request (process 3). Few-shot examples are part of the request. */
export function autocompleteRequest(sourceCode: string, prompt: string): string {
  return `You help an artist write a prompt that will modify a p5.js sketch. Propose up to three short, creative continuations of the artist's unfinished prompt.

Examples:
Sketch: bouncing circles. Prompt so far: "make the circles" -> ["leave fading trails as they move", "pulse in size with a slow heartbeat rhythm", "change color when they hit a wall"]
Sketch: grid of squares. Prompt so far: "rotate" -> [" each square based on its distance to the mouse", " the whole grid slowly like a turning tile floor", " the squares randomly every few seconds"]
Sketch: noise landscape. Prompt so far: "add a sunset" -> [" gradient from deep orange to violet behind the hills", " with a large glowing sun that sinks over time", " and tint the landscape with warm light"]

The connected sketch:
${fence(sourceCode)}

The artist's prompt so far: "${prompt}"

Each continuation is text that is appended directly to the prompt so far (start with a space if a new word begins). Keep each under 15 words and make them specific to this sketch.
Return ONLY a JSON array of up to 3 strings.`;
}

/** Step 1 of process 4: generate semantic_map from prompt + source code. */
export function semanticMapRequest(sourceCode: string, prompt: string): string {
  return `An artist wants to modify a p5.js sketch and then fine-tune the result with sliders tied to the words of their prompt.

Current sketch:
${fence(sourceCode)}

Artist's prompt: "${prompt}"

Identify 2 to 5 key phrases from the prompt (verbatim or near-verbatim substrings) whose intensity or amount could be controlled by a number. For each phrase, choose a new or existing global variable name (camelCase JavaScript identifier) that will control it in the modified sketch, a numeric range, and a default value inside the range that best matches the prompt.

Return ONLY JSON of the form:
{"mappings": [{"phrase": "...", "variable": "...", "min": 0, "max": 1, "value": 0.5, "description": "what increasing it does"}]}`;
}

/** semantic_generation_request (process 4, step 2). Built from the semantic map + history context. */
export function semanticGenerationRequest(
  sourceCode: string,
  prompt: string,
  map: { phrase: string; variable: string; min: number; max: number; value: number; description: string }[],
): string {
  const decls = map
    .map((m) => `let ${m.variable} = ${m.value}; // "${m.phrase}" (${m.min}..${m.max}): ${m.description}`)
    .join('\n');
  return `You are a creative-coding assistant modifying an artist's p5.js sketch so that phrases of the artist's prompt are controlled by global variables.

Current sketch:
${fence(sourceCode)}

Artist's prompt: "${prompt}"

Semantic parameter mapping. The modified sketch MUST start with exactly these top-level numeric declarations (one per line, numeric literal values, no expressions), and the code MUST read these variables every frame inside draw() (or functions called from draw()) so that changing their value visibly changes the corresponding aspect of the sketch:
${decls}

${P5_RULES}
${CODE_OUTPUT}`;
}

/** merge_request, step 1 (process 10): model decides how to combine → merge_prompt. */
export function mergeInstructionRequest(codes: string[], names: string[]): string {
  return `An artist wants to merge several p5.js sketches into a new one that combines their most distinctive features.

${labelled(codes, names)}

Decide how to combine their features (e.g. the shapes of one with the motion or palette of another). Write a single natural-language merge instruction (1-3 sentences) that an artist could read and that a programmer could follow to write the merged sketch. Refer to the sketches by their quoted names.

Return ONLY the instruction text.`;
}

/** step 2 of process 10: generate merged_code from merge_prompt + source codes. */
export function mergeCodeRequest(codes: string[], names: string[], mergePrompt: string): string {
  return `Write a new p5.js sketch that merges the following sketches according to the merge instruction.

${labelled(codes, names)}

Merge instruction: "${mergePrompt}"

${P5_RULES}
${CODE_OUTPUT}`;
}

/** extraction_request (process 11). */
export function extractionRequest(sourceCode: string, prompt: string): string {
  return `An artist wants to isolate one property of a p5.js sketch into a new, independent sketch.

Source sketch:
${fence(sourceCode)}

Property to extract: "${prompt}"

Write a new, minimal, self-contained sketch that implements ONLY this property as it appears in the source sketch (same values, colors, functions, timing), presented on its own so it is clearly visible. Drop everything unrelated.
${P5_RULES}
${CODE_OUTPUT}`;
}

/** comparison_request (process 12). */
export function comparisonRequest(codes: string[], names: string[]): string {
  return `Compare the following p5.js sketches.

${labelled(codes, names)}

Describe their similarities and differences at three levels:
- semantic: what each sketch depicts or means, its concept and behavior;
- visual: visual properties such as shapes, colors, composition, motion, texture;
- code: implementation-level similarities and differences (structure, functions, variables, techniques).
Write so that the text can be reused as a modification prompt (refer to the sketches by their quoted names and use concrete phrases such as: "Waves" uses a warm orange palette while "Grid" uses blue). Each field 2-4 sentences.

Return ONLY JSON: {"semantic": "...", "visual": "...", "code": "..."}`;
}
