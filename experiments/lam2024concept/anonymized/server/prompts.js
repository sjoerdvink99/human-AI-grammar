// One prompt per model operation in the design. Each prompt is built only from the
// representations present in the state that precedes the operation.

const JSON_ONLY = 'Respond with a single JSON value and nothing else: no prose, no code fences.';

const focusLine = (seed) => (seed ? `Analysis focus (from the user): "${seed}".` : 'No specific focus: consider the main ideas.');

// P2 model_1 extract: r3 texts + r2 config -> r5 quotes
export const EXTRACT = {
  system: `You extract verbatim quotes from documents for qualitative analysis. ${JSON_ONLY}`,
  build: ({ seed, docs, maxQuotes = 3 }) => `${focusLine(seed)}
For each document below, copy up to ${maxQuotes} short quotes (verbatim substrings, each at most 30 words) that best capture what it says about the focus. If nothing is relevant, return an empty list.

Documents:
${docs.map((d) => `[${d.id}] ${d.text}`).join('\n')}

Return: {"items":[{"id":"<doc id>","quotes":["..."]}]}`,
};

// P2 model_1 generate~: r5 quotes -> r6 bullet summaries
export const SUMMARIZE = {
  system: `You summarize quotes into short, high-level bullet points. ${JSON_ONLY}`,
  build: ({ seed, items, maxBullets = 2 }) => `${focusLine(seed)}
For each document, write 1-${maxBullets} bullet points (each 5-15 words) that state the key ideas in the quotes, in general terms rather than document-specific details.

Quotes per document:
${items.map((it) => `[${it.id}] ${it.quotes.map((q) => `"${q}"`).join(' | ')}`).join('\n')}

Return: {"items":[{"id":"<doc id>","bullets":["..."]}]}`,
};

// P2 model_2 generate~: clustered bullets (r7 + r9) -> r10 concepts
export const SYNTHESIZE = {
  system: `You induce high-level concepts from clusters of related statements. A concept has a short name and a yes/no criterion prompt that can be applied to any document. ${JSON_ONLY}`,
  build: ({ seed, bullets, maxConcepts, existing }) => `${focusLine(seed)}
Here is a cluster of related bullet points (each tagged with its source document id):
${bullets.map((b) => `- [${b.docId}] ${b.text}`).join('\n')}
${existing.length ? `\nConcepts that already exist (do not duplicate them):\n${existing.map((c) => `- ${c.name}: ${c.prompt}`).join('\n')}\n` : ''}
Write ${maxConcepts === 1 ? '1 concept' : `1 to ${maxConcepts} concepts`} that capture the shared theme(s) of this cluster. Concepts must be general enough to apply to several different documents (a recurring theme, not one incident). Each concept:
- "name": 2-5 words
- "prompt": a yes/no question of at most 20 words, of the form "Does the text ...?"
- "exampleIds": ids of 1-3 source documents that best illustrate it

Return: {"concepts":[{"name":"...","prompt":"...","exampleIds":["..."]}]}`,
};

// P2/P8/P9 model_1 evaluate~: concept r4/r30/r35 + documents r1 -> r11/r31/r36 scores
export const SCORE = {
  system: `You are a careful annotator who applies a concept criterion to documents. ${JSON_ONLY}`,
  build: ({ concept, docs }) => `Concept: "${concept.name}"
Criterion: ${concept.prompt}

For each document, rate how well it matches the criterion on this scale: 0 (not at all), 0.25 (unlikely), 0.5 (somewhat), 0.75 (likely), 1 (clearly). Give a one-sentence rationale and copy the most relevant verbatim quote ("" if none).

Documents:
${docs.map((d) => `[${d.id}] ${d.text}`).join('\n')}

Return: {"items":[{"id":"<doc id>","score":0,"rationale":"...","highlight":"..."}]}`,
};

// P10 model_4 compose~: selected concepts r40 -> merged concept r41
export const MERGE = {
  system: `You merge overlapping analysis concepts into one. ${JSON_ONLY}`,
  build: ({ concepts }) => `Merge these concepts into one concept that covers all of them:
${concepts.map((c) => `- ${c.name}: ${c.prompt}`).join('\n')}

Return: {"name":"2-5 words","prompt":"Does the text ...? (at most 20 words)"}`,
};

// P11 model_4 decompose~: selected concept r42 -> sub-concepts r43*
export const SPLIT = {
  system: `You split a broad analysis concept into narrower sub-concepts. ${JSON_ONLY}`,
  build: ({ concept, examples }) => `Split this concept into 2-4 narrower, non-overlapping sub-concepts:
- ${concept.name}: ${concept.prompt}
${examples?.length ? `Example statements it was induced from:\n${examples.map((e) => `- ${e}`).join('\n')}\n` : ''}
Return: {"concepts":[{"name":"2-5 words","prompt":"Does the text ...? (at most 20 words)"}]}`,
};
