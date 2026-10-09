// Deterministic tool steps. Pure ES module shared by server and browser.
import { CONTEXT_FIELDS } from './schemas.js';

export const DEFAULT_DESIGN_GUIDANCE = `Follow established survey methodology:
- Start with easy, non-sensitive questions; put demographics at the end.
- One idea per question (no double-barreled questions).
- Use neutral, non-leading wording; avoid jargon, double negatives and loaded terms.
- Response options must be exhaustive and mutually exclusive; include "Other" or "Prefer not to say" where appropriate.
- Use balanced Likert scales (5 points by default) with labelled endpoints.
- Keep questions short and answerable by the target population.
- Every question must serve a research question in the project context.`;

export function formatContext(ctx) {
  return CONTEXT_FIELDS.map((f) => `${f.label}: ${(ctx?.[f.id] || '').trim() || '(not specified)'}`).join('\n');
}

/** tool_1 compose: (project_context + design_guidance) -> draft_prompt */
export function composeDraftPrompt(projectContext, designGuidance) {
  return [
    'Design a complete survey questionnaire for the following research project.',
    '',
    '## Project context',
    formatContext(projectContext),
    '',
    '## Design guidance',
    (designGuidance || '').trim() || '(none)',
    '',
    '## Output',
    'Return a title, a short introduction addressed to respondents, and an ordered list of questions.',
    'Each question has text, a type (single_choice, multiple_choice, likert, rating, open_ended) and options',
    '(answer options for choice/likert/rating questions, an empty list for open_ended).',
  ].join('\n');
}

export function formatQuestion(q, index) {
  const head = `${q.id}${index != null ? ` (Q${index + 1})` : ''} [${q.type}] ${q.text}`;
  return q.options?.length ? `${head}\n    options: ${q.options.join(' | ')}` : head;
}

export function formatQuestionnaire(qn) {
  return [
    `Title: ${qn.title}`,
    `Introduction: ${qn.introduction}`,
    'Questions:',
    ...qn.questions.map((q, i) => formatQuestion(q, i)),
  ].join('\n');
}

/** Counts of questions per topic (part of tool_2 translate). */
export function topicCounts(topics, assignments) {
  return topics.map((t) => ({
    topic: t,
    count: assignments.filter((a) => a.topics.includes(t)).length,
  }));
}

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

/** tool_2 translate: (topics + topic_assignments) -> topic_distribution (SVG bar chart) */
export function topicDistribution(topics, assignments, { width = 380 } = {}) {
  const data = topicCounts(topics, assignments);
  const max = Math.max(1, ...data.map((d) => d.count));
  const rowH = 30, labelW = 160, pad = 8, barMax = width - labelW - 40;
  const height = data.length * rowH + pad * 2;
  const rows = data.map((d, i) => {
    const y = pad + i * rowH;
    const w = d.count === 0 ? 0 : Math.max(3, (d.count / max) * barMax);
    const label = d.topic.length > 22 ? d.topic.slice(0, 21) + '…' : d.topic;
    return `<g class="bar" data-topic="${esc(d.topic)}" tabindex="0" role="button" aria-label="${esc(d.topic)}: ${d.count} questions">
      <title>${esc(d.topic)}: ${d.count} question${d.count === 1 ? '' : 's'}</title>
      <rect class="hit" x="0" y="${y}" width="${width}" height="${rowH - 4}" fill="transparent"/>
      <text x="${labelW - 6}" y="${y + rowH / 2 + 2}" text-anchor="end" class="bar-label">${esc(label)}</text>
      <rect x="${labelW}" y="${y + 4}" width="${w}" height="${rowH - 12}" rx="3" class="${d.count === 0 ? 'bar-empty' : 'bar-fill'}"/>
      <text x="${labelW + w + 6}" y="${y + rowH / 2 + 2}" class="bar-value">${d.count === 0 ? '0 — gap' : d.count}</text>
    </g>`;
  });
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="100%" class="topic-chart">${rows.join('')}</svg>`;
}
