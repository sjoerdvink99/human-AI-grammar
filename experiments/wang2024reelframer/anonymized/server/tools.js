// Deterministic [tool …] steps from the design.

/** P1.5 [tool compose]: r4_2 plan → r5 storyPrompt (instruction language) */
export function composeStoryPrompt(plan) {
  const beats = plan.beats.map((b, i) => `${i + 1}. ${b.summary}`).join('\n');
  return [
    `Write a children's story titled "${plan.title}" for readers aged about ${plan.audienceAge}.`,
    `Learning goal: ${plan.learningGoal}`,
    `Setting: ${plan.setting}`,
    `Characters:\n${plan.characters.map((c) => `- ${c}`).join('\n')}`,
    `Follow these story beats in order, giving each one at least one paragraph:\n${beats}`,
    `Explain the concept accurately but in words a ${plan.audienceAge}-year-old understands.`,
    `Length: about ${Math.max(6, plan.beats.length * 2)} short paragraphs. Output only the story text, no title, no headings, no commentary.`,
  ].join('\n\n');
}

/** P2.2 [tool compose]: r9 visual design → r10* asset prompts (one per character and setting) */
export function composeAssetPrompts(design) {
  const style = `Art style: ${design.artStyle}.${design.palette.length ? ` Use this colour palette where it fits: ${design.palette.join(', ')}.` : ''}`;
  return [
    ...design.characters.map((c) => ({
      kind: 'character',
      name: c.name,
      prompt: `A character reference illustration of ${c.name}, standing alone and facing the viewer on a plain light background. Appearance: ${c.appearance}. ${style}`,
    })),
    ...design.settings.map((s) => ({
      kind: 'setting',
      name: s.name,
      prompt: `A background illustration of the place "${s.name}", with no characters in it. Look: ${s.look}. ${style}`,
    })),
  ];
}

/** P3.2 [tool compose]: r13* pages (+ r9 design for consistency) → r14* page prompts */
export function composePagePrompts(pages, design) {
  const byName = Object.fromEntries(design.characters.map((c) => [c.name, c.appearance]));
  const settings = Object.fromEntries(design.settings.map((s) => [s.name, s.look]));
  return pages.map((p) => ({
    page: p.page,
    prompt: [
      `A storybook page illustration. Scene: ${p.scene}`,
      `Place: ${p.setting} — ${settings[p.setting] || ''}`,
      p.characters.length
        ? `Characters (draw them exactly as described so they look the same on every page):\n${p.characters.map((n) => `- ${n}: ${byName[n]}`).join('\n')}`
        : 'No characters are visible.',
      `Art style: ${design.artStyle}.${design.palette.length ? ` Palette: ${design.palette.join(', ')}.` : ''}`,
    ].join('\n'),
  }));
}

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const svgDataUri = (svg) => `data:image/svg+xml;base64,${Buffer.from(svg, 'utf8').toString('base64')}`;

/** P3.4 [tool compose]: r6_2 + r13* + r15* → r16 storybook (standalone multimodal HTML) */
export function composeStorybook({ title, pages, pageImages }) {
  const imgFor = Object.fromEntries((pageImages || []).map((im) => [im.page, im.svg]));
  const body = pages.map((p) => `
  <section class="page">
    ${imgFor[p.page] ? `<img alt="Illustration for page ${p.page}" src="${svgDataUri(imgFor[p.page])}">` : '<div class="noimg">(no illustration)</div>'}
    <p>${esc(p.text)}</p>
    <span class="num">${p.page}</span>
  </section>`).join('\n');
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>${esc(title)}</title>
<style>
body{font-family:Georgia,serif;background:#f4efe6;margin:0;padding:2rem;color:#2b2b2b}
h1{text-align:center;font-size:2.4rem}
.page{background:#fffdf8;max-width:720px;margin:2rem auto;padding:1.5rem;border-radius:10px;box-shadow:0 2px 10px #0002;position:relative;page-break-after:always}
.page img{width:100%;border-radius:6px;display:block}
.page p{font-size:1.35rem;line-height:1.6}
.num{position:absolute;bottom:.6rem;right:1rem;color:#999}
.noimg{height:200px;display:grid;place-items:center;background:#eee;color:#999}
</style></head><body>
<h1>${esc(title)}</h1>
${body}
</body></html>`;
}
