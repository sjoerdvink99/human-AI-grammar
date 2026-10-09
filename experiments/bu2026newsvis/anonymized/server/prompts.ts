// One prompt per model operation, built only from the representations in the preceding state.
import type { AnimationType, Chunk, DataRequest, Document, Outline, RelevantChunk, SectionDraft, StyleSpec, Table } from "../shared/types.js";

const LENGTH_WORDS = { short: 120, medium: 250, long: 400 } as const;

/** P1 [model_1 decompose] r1 → r3 */
export const decomposePrompt = (docs: Document[]) => `Split each source document into self-contained chunks of one to three sentences.
Keep the wording of the source (light trimming only). Do not invent content. Skip boilerplate (bylines, navigation, ads).

Documents:
${docs.map((d) => `<document id="${d.id}" title="${d.title}">\n${d.text}\n</document>`).join("\n")}

Answer with JSON: {"chunks": [{"docId": "<document id>", "text": "<chunk>"}]}`;

/** P1 [model_1 assign] r3 + r4 → r5 */
export const assignPrompt = (chunks: Chunk[], relevant: RelevantChunk[]) => {
  const rel = new Map(relevant.map((r) => [r.chunkId, r]));
  return `Assign each chunk one narrative role for a short data story:
- hook: a striking fact or question that opens the story
- context: background needed to understand the topic
- data: a quantitative claim that a chart could show
- insight: an interpretation, cause or consequence
- conclusion: an outlook, call to action or closing thought
- omit: irrelevant or redundant

Chunks marked RELEVANT matched the author's focus questions; prefer them and omit most unmarked chunks.

${chunks.map((c) => `[${c.id}]${rel.has(c.id) ? ` RELEVANT (to: ${rel.get(c.id)!.question})` : ""} ${c.text}`).join("\n")}

Answer with JSON: {"labels": [{"chunkId": "<id>", "role": "hook|context|data|insight|conclusion|omit"}]} with one entry per chunk.`;
};

/** P1 [model_1 compose]~ r3 + r5 → r6 */
export const composeSectionsPrompt = (groups: { role: string; chunks: string[] }[]) => `Write one short paragraph (2-4 sentences) per narrative role, using only the facts in its chunks.
Keep numbers exactly as stated.

${groups.map((g) => `## ${g.role}\n${g.chunks.map((c) => `- ${c}`).join("\n")}`).join("\n\n")}

Answer with JSON: {"sections": [{"role": "<role>", "text": "<paragraph>"}]} in the order hook, context, data, insight, conclusion (only roles listed above).`;

/** P1 [model_1 compose]~ r6 → r7 */
export const composeOutlinePrompt = (drafts: SectionDraft[]) => `Compose a story outline for a narrated data video from these section drafts.
Give the story a title and a one-sentence summary. Keep one outline section per draft, in order, with a short heading,
the section text (you may tighten it), and "dataNeed": what data a chart in this section would need (empty string if none).

${drafts.map((d) => `## ${d.role}\n${d.text}`).join("\n\n")}

Answer with JSON: {"title": "...", "summary": "...", "sections": [{"role": "<role>", "heading": "...", "text": "...", "dataNeed": "..."}]}`;

/** P3 [model_1 generate]~ r7 + r8 → r9 */
export const scriptPrompt = (outline: Outline, style: StyleSpec) => `Write the voice-over narration script for a data video.
Audience: ${style.audience}. Tone: ${style.tone}. Length: about ${LENGTH_WORDS[style.length]} words.
Follow the outline order. Plain spoken sentences, no stage directions, no headings.

Outline: ${JSON.stringify(outline)}

Answer with JSON: {"script": "<narration>"}`;

/** P3 [model_1 expand]~ r9 + r7 + r8 → r10 */
export const expandPrompt = (script: string, outline: Outline, style: StyleSpec) => `Expand the narration into one illustration prompt per outline section.
Each prompt describes a single clear subject on a plain background (it will be cut out and placed next to a caption),
in a ${style.visualStyle} style with the palette "${style.palette}". No text, numbers or charts in the image.

Script: ${script}

Sections:
${outline.sections.map((s) => `[${s.id}] ${s.heading}: ${s.text}`).join("\n")}

Answer with JSON: {"prompts": [{"sectionId": "<id>", "prompt": "<image prompt>"}]} with exactly one entry per section id.`;

/** P3/P4 [model_2 generate]~ r10 / r13_2 → r11 / r14 */
export const illustrationPrompt = (prompt: string) => `Image prompt: ${prompt}

Draw it as one SVG (viewBox="0 0 800 600"). Use a single full-size background <rect id="background"> first,
then the subject grouped in <g id="subject">. Simple shapes, at most ~60 elements, no <text>, no external images.
Answer with JSON: {"svg": "<svg ...>...</svg>"}`;

/** P6 [model_1 select] r7 + r17 + r15 → r16 */
export const selectTablePrompt = (outline: Outline | undefined, table: Table, req: DataRequest) => `Select the part of a table needed for a chart in this data story.
Story: ${outline ? `${outline.title} — ${outline.sections.map((s) => s.dataNeed).filter(Boolean).join("; ")}` : "(no outline)"}
Request: ${req.question}. Keywords: ${req.keywords.join(", ") || "-"}. Preferred columns: ${req.columns.join(", ") || "-"}. At most ${req.maxRows} rows.

Columns: ${table.columns.join(", ")}
Rows (index: values):
${table.rows.slice(0, 300).map((r, i) => `${i}: ${table.columns.map((c) => r[c]).join(" | ")}`).join("\n")}

Answer with JSON: {"columns": ["<column>", ...], "rowIndices": [<int>, ...], "reason": "<one sentence>"}`;

/** P7 [model_1 generate]~ r16 + r9 → r18 */
export const chartSpecPrompt = (table: Table, script: string) => `Write a Vega-Lite v5 specification for the single chart that best supports this narration.
Use only these columns: ${table.columns.join(", ")}.
Sample rows: ${JSON.stringify(table.rows.slice(0, 8))}
Use "data": {"name": "table"} (the data will be inlined), width 640, height 360, a single mark (bar, line, area, point or arc), and a title.

Narration: ${script || "(none yet)"}

Answer with JSON: {"spec": { ...vega-lite spec... }}`;

/** P9 [model_1 generate]~ r18 + r7 + r2 + r22 → r23 */
export const segmentsPrompt = (spec: string, outline: Outline, questions: string[], types: AnimationType[], fields: Record<string, unknown[]>) => `Write the narration for an animated chart as 3-6 short spoken segments (one or two sentences each).
Each segment animates part of the chart with one animation type from: ${types.join(", ")}.
- highlight: outline the target marks; zoom: zoom into them; dim: fade everything else; annotate: show "note" as a callout; reveal: wipe the chart in up to the target.
The target names a data field and the values of the marks the segment talks about (empty values = whole chart).
Answer the author's questions where the data allows: ${questions.join(" / ") || "-"}

Story: ${outline.title} — ${outline.summary}
Chart spec: ${spec}
Fields and values: ${JSON.stringify(fields)}

Answer with JSON: {"segments": [{"text": "...", "animation": "<type>", "target": {"field": "<field>", "values": [...]}, "note": "<short callout or empty>"}]}`;

/** P11/P12 [model_3 extract] r11 / r20 → r29 / r33 */
export const extractPrompt = (svg: string, kind: "illustration" | "chart") =>
  kind === "illustration"
    ? `Remove the background of this SVG illustration: delete full-size background rectangles, sky/ground fills and frames; keep the main subject exactly as drawn. Keep the root <svg> and viewBox.

${svg}

Answer with JSON: {"svg": "<svg ...>...</svg>"}`
    : `This SVG is a rendered chart. List what to remove so only the chart itself remains on a transparent background: the full-size white background rect and chart frame/background fills. Do not remove marks, axes or labels.

${svg}

Answer with JSON: {"removeBackgroundRect": true|false}`;
