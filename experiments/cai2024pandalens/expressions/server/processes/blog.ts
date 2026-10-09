// Process 7 (select moments, write blog), process 8 (voice revisions), process 9 (travel document).
import { readFileSync, existsSync } from 'node:fs';
import { Marked } from 'marked';
import { callModel } from '../llm.ts';
import { dataPath, store } from '../store.ts';
import type { BlogState, MomentOption, MomentRecord } from '../../shared/types.ts';

const SYSTEM_6 =
  'You are a travel-journal companion that turns a traveller\'s captured moments into a travel blog written in their own style. ' +
  'Use only facts present in the moments; never invent names, places or events.';

export const DEFAULT_WRITING_STYLE = '- first person, past tense\n- warm and vivid, concrete sensory detail\n- short paragraphs';

const momentText = (m: MomentRecord) =>
  `[${m.id}] ${m.context.timeText}` +
  (m.context.location ? ` @ ${m.context.location.lat.toFixed(4)},${m.context.location.lon.toFixed(4)}` : '') +
  `\n  caption: ${m.context.photoCaption}\n  summary: ${m.summary}` +
  (m.context.voiceTranscript ? `\n  comment: ${m.context.voiceTranscript}` : '') +
  (m.qa.length ? '\n' + m.qa.map((q) => `  Q: ${q.question}\n  A: ${q.answer}`).join('\n') : '');

// (moment_records_2)* + (writing_style_1) -> [model_6 extract]~ -> (moment_options_1: artifact language)*
export async function model6ExtractMomentOptions(records: MomentRecord[], writingStyle: string): Promise<MomentOption[]> {
  if (!records.length) throw new Error('The journal has no moments yet.');
  const out = await callModel<{ options: MomentOption[] }>({
    role: 'model_6',
    system: SYSTEM_6,
    prompt:
      `Moments of the trip:\n${records.map(momentText).join('\n\n')}\n\nWriting style of the blog:\n${writingStyle || DEFAULT_WRITING_STYLE}\n\n` +
      `Pick the moments that would make the strongest blog material (up to ${Math.min(10, records.length)}), in trip order. ` +
      'For each, give its id and one sentence (max 25 words) saying what it would contribute to the story.',
    schema: {
      type: 'object',
      properties: {
        options: {
          type: 'array',
          items: { type: 'object', properties: { momentId: { type: 'string', enum: records.map((r) => r.id) }, text: { type: 'string' } }, required: ['momentId', 'text'] },
        },
      },
      required: ['options'],
    },
  });
  const ids = new Set(records.map((r) => r.id));
  const seen = new Set<string>();
  const options = (out.options ?? []).filter((o) => ids.has(o.momentId) && o.text?.trim() && !seen.has(o.momentId) && seen.add(o.momentId));
  if (!options.length) throw new Error('model_6 returned no usable moment options');
  return options.map((o) => ({ momentId: o.momentId, text: o.text.trim() }));
}

/** Keep only photo references to selected moments. */
export function validateBlogMarkdown(md: string, allowedIds: string[]): string {
  const allowed = new Set(allowedIds);
  return md.replace(/!\[([^\]]*)\]\(moment:([^)\s]+)\)/g, (all, _alt, id) => (allowed.has(id) ? all : '')).trim();
}

// (moment_records_2)* + (writing_style_1) + (selected_moments_1)* -> [model_6 generate]~ -> (blog_1: artifact language)
export async function model6GenerateBlog(records: MomentRecord[], writingStyle: string, selectedMoments: string[]): Promise<string> {
  const chosen = records.filter((r) => selectedMoments.includes(r.id));
  if (!chosen.length) throw new Error('Select at least one moment.');
  const out = await callModel<{ markdown: string }>({
    role: 'model_6',
    system: SYSTEM_6,
    prompt:
      `Selected moments, in trip order:\n${chosen.map(momentText).join('\n\n')}\n\nWriting style (follow it closely):\n${writingStyle || DEFAULT_WRITING_STYLE}\n\n` +
      'Write the travel blog post in Markdown: a "# " title, then sections and paragraphs. ' +
      'Place each moment\'s photo where it fits using exactly ![short caption](moment:ID) with the moment id. 300–700 words.',
    schema: { type: 'object', properties: { markdown: { type: 'string' } }, required: ['markdown'] },
  });
  const md = validateBlogMarkdown(out.markdown ?? '', selectedMoments);
  if (!md) throw new Error('model_6 returned an empty blog');
  return md;
}

// P8 — (blog_1) + (revision_1) -> [model_6 modify]~ -> (blog_1)
export async function model6ModifyBlog(blog: string, revision: string, selectedMoments: string[]): Promise<string> {
  if (!revision.trim()) throw new Error('The revision request is empty.');
  const out = await callModel<{ markdown: string }>({
    role: 'model_6',
    system: SYSTEM_6,
    prompt:
      `Current blog post (Markdown):\n"""\n${blog}\n"""\n\nThe traveller asked for this revision (spoken, transcribed): "${revision}"\n\n` +
      'Return the full revised post in Markdown. Change only what the request asks for; keep the style and keep photo references of the form ![caption](moment:ID).',
    schema: { type: 'object', properties: { markdown: { type: 'string' } }, required: ['markdown'] },
  });
  const md = validateBlogMarkdown(out.markdown ?? '', selectedMoments);
  if (!md) throw new Error('model_6 returned an empty blog');
  return md;
}

export function currentBlog(b: BlogState): string {
  return b.current >= 0 ? b.versions[b.current]?.markdown ?? '' : '';
}

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

const md = new Marked({ renderer: { html: ({ text }) => esc(text) } }); // model output: no raw HTML

function photoDataUri(url: string): string {
  const f = dataPath(url);
  return existsSync(f) ? `data:image/jpeg;base64,${readFileSync(f).toString('base64')}` : '';
}

// P9 — (blog_1) + (moment_records_2)* + (selected_moments_1)* -> [tool_1 compose] -> (travel_document_1: artifact multimodal)
export function tool1ComposeTravelDocument(blog: string, records: MomentRecord[], selectedMoments: string[]): string {
  const byId = new Map(records.map((r) => [r.id, r]));
  const markdown = blog.replace(/!\[([^\]]*)\]\(moment:([^)\s]+)\)/g, (_all, alt, id) => {
    const r = byId.get(id);
    return r ? `![${alt}](${photoDataUri(r.photoUrl)})` : '';
  });
  const body = md.parse(markdown, { async: false }) as string;
  const title = (blog.match(/^#\s+(.+)$/m)?.[1] ?? 'Travel journal').trim();
  const moments = selectedMoments
    .map((id) => byId.get(id))
    .filter((r): r is MomentRecord => Boolean(r))
    .map(
      (r) => `<figure class="moment"><img src="${photoDataUri(r.photoUrl)}" alt="${esc(r.context.photoCaption)}">
<figcaption><strong>${esc(r.context.timeText)}</strong>${
        r.context.location ? ` · <a href="https://www.openstreetmap.org/?mlat=${r.context.location.lat}&mlon=${r.context.location.lon}#map=17/${r.context.location.lat}/${r.context.location.lon}">${r.context.location.lat.toFixed(4)}, ${r.context.location.lon.toFixed(4)}</a>` : ''
      }<br>${esc(r.summary)}</figcaption></figure>`,
    )
    .join('\n');
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)}</title><style>
body{font:18px/1.65 Georgia,serif;max-width:46rem;margin:3rem auto;padding:0 1.2rem;color:#222;background:#fbfaf7}
h1{font-size:2.3rem;line-height:1.2}img{max-width:100%;border-radius:6px;display:block;margin:1.2rem auto}
.moments{margin-top:4rem;border-top:1px solid #ddd;padding-top:1rem}.moments h2{font-family:system-ui,sans-serif;font-size:1rem;text-transform:uppercase;letter-spacing:.08em;color:#777}
.moment{display:grid;grid-template-columns:180px 1fr;gap:1rem;margin:1.2rem 0;font:15px/1.5 system-ui,sans-serif}.moment img{margin:0;width:180px}
footer{margin-top:3rem;font:13px system-ui,sans-serif;color:#999}
</style></head><body><article>${body}</article>
<section class="moments"><h2>Moments</h2>${moments}</section>
<footer>Composed ${esc(new Date().toLocaleString('en-GB'))}</footer></body></html>`;
}

export function travelDocument(): string {
  const b = store.getBlog();
  const blog = currentBlog(b);
  if (!blog) throw new Error('Write the blog first.');
  return tool1ComposeTravelDocument(blog, store.getMoments(), b.selectedMoments);
}
