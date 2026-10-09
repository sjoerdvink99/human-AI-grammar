// Validation of generative outputs, enforced where the representations are produced.
const clean = (s) => String(s ?? '').replace(/[*_#`]+/g, '').replace(/\s+/g, ' ').trim();

export class ValidationError extends Error {}

function text(out, key, maxLen = 3000) {
  const v = clean(out?.[key]);
  if (!v) throw new ValidationError(`Model output is missing "${key}"`);
  return v.slice(0, maxLen);
}

// questions: exactly three questions to spark family discussion.
function questions(out) {
  const qs = Array.isArray(out?.questions) ? out.questions.map(clean).filter(Boolean) : [];
  if (qs.length < 3) throw new ValidationError('Model output must contain three questions');
  return qs.slice(0, 3).map((q) => (/[?]$/.test(q) ? q : `${q.replace(/[.!]+$/, '')}?`));
}

export function validateGenerated(out) {
  return {
    title: text(out, 'title', 120),
    descriptive_description: text(out, 'descriptive_description'),
    creative_description: text(out, 'creative_description'),
    questions: questions(out),
  };
}

export function validateUpdated(out) {
  return {
    descriptive_description: text(out, 'descriptive_description'),
    creative_description: text(out, 'creative_description'),
    questions: questions(out),
  };
}
