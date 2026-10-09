// Processes 7 and 8 — select moments, draft and revise the blog (model_6).
import { callModelValidated } from '../model.js';
import { getState, save } from '../state.js';

const SYS6 = 'You are model_6, a travel-blog writing assistant working from moments a traveller captured with smart glasses. Output JSON only.';

const momentText = (m) => JSON.stringify({
  id: m.id, time: m.context.time, place: m.context.location?.label || null,
  summary: m.summary, caption: m.context.photo_caption, said: m.context.voice_transcript,
  text_in_photo: m.context.ocr_text || undefined, sound: m.context.ambient_category,
  dialogue: m.dialogue.filter((d) => d.answer).map((d) => ({ q: d.question, a: d.answer })),
});

/** (moment_records_2* + writing_style_1) -> [model_6 extract]~ -> (moment_options_1)* */
export async function listMomentOptions() {
  const st = getState();
  if (!st.moment_records.length) return [];
  const ids = new Set(st.moment_records.map((m) => m.id));
  const r = await callModelValidated({
    actor: 'model_6', system: SYS6,
    prompt: `Recorded moments:\n${st.moment_records.map(momentText).join('\n')}\n\n` +
      'For EVERY moment, write a concise option label (max 14 words) that helps the traveller recognise the moment and decide whether to include it in their blog. Describe the moment itself; do not comment on the data. Keep the ids.',
    schema: { type: 'object', properties: { options: { type: 'array', items: { type: 'object', properties: { id: { type: 'string' }, summary: { type: 'string' } }, required: ['id', 'summary'] } } }, required: ['options'] },
  }, (r) => {
    const got = new Set((r.options || []).map((o) => o.id));
    const missing = [...ids].filter((i) => !got.has(i));
    return missing.length ? `missing ids ${missing.join(', ')}` : null;
  });
  st.moment_options = r.options.filter((o) => ids.has(o.id));
  save();
  return st.moment_options;
}

/** (moment_records_2* + writing_style_1 + selected_moments_1*) -> [model_6 generate]~ -> (blog_1) */
export async function draftBlog(selected) {
  const st = getState();
  const chosen = st.moment_records.filter((m) => selected.includes(m.id)).sort((a, b) => a.timestamp - b.timestamp);
  if (!chosen.length) throw new Error('select at least one moment');
  const r = await callModelValidated({
    actor: 'model_6', system: SYS6,
    prompt: `Writing style instruction:\n"""${st.writing_style || 'Warm, personal, first-person travel blog.'}"""\n\n` +
      `Selected moments in chronological order:\n${chosen.map(momentText).join('\n')}\n\n` +
      'Write a travel blog post from these moments only. Use the traveller\'s own words and answers where possible and do not invent events. ' +
      'Return a title and the body as Markdown-free plain paragraphs separated by blank lines.',
    schema: { type: 'object', properties: { title: { type: 'string' }, body: { type: 'string' } }, required: ['title', 'body'] },
  }, (r) => (r.body?.trim().length > 50 ? null : 'body too short'));
  st.selected_moments = chosen.map((m) => m.id);
  st.blog = { versions: [{ title: r.title.trim(), body: r.body.trim() }], revisions: [], accepted: false };
  save();
  return st.blog;
}

/** (blog_1 + revision_1) -> [model_6 modify]~ -> (blog_1). Earlier versions are kept for comparison/revert. */
export async function reviseBlog(revision) {
  const st = getState();
  const cur = st.blog.versions.at(-1);
  if (!cur) throw new Error('no blog yet');
  const r = await callModelValidated({
    actor: 'model_6', system: SYS6,
    prompt: `Current blog:\nTITLE: ${cur.title}\n\n${cur.body}\n\nThe traveller asked (spoken): "${revision}"\n\n` +
      'Revise the blog to satisfy the request while keeping everything else. Return title and body as plain paragraphs separated by blank lines.',
    schema: { type: 'object', properties: { title: { type: 'string' }, body: { type: 'string' } }, required: ['title', 'body'] },
  }, (r) => (r.body?.trim() ? null : 'body required'));
  st.blog.versions.push({ title: r.title.trim(), body: r.body.trim() });
  st.blog.revisions.push(revision);
  st.blog.accepted = false;
  save();
  return st.blog;
}

export function revertBlog(index) {
  const st = getState();
  const v = st.blog.versions[index];
  if (!v) throw new Error('no such version');
  st.blog.versions.push({ ...v });
  st.blog.revisions.push(`(reverted to version ${index + 1})`);
  save();
  return st.blog;
}
