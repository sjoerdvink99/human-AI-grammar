// Model steps. One prompt per [model op]; each prompt is built only from the
// representations in the state that precedes the step in design.json.
import { callModelJson } from './model.js';

const SYSTEM =
  'You are a careful career-writing assistant. You only use facts present in the resume; ' +
  'you never invent employers, titles, numbers, or skills. Rationales address the person directly as "you"; ' +
  'never use gendered pronouns for them. You answer with a single JSON object and nothing else.';

const MAX_INPUT = 20000;

function req(text, name) {
  const s = typeof text === 'string' ? text.trim() : '';
  if (!s) throw Object.assign(new Error(`${name} is required`), { status: 400 });
  if (s.length > MAX_INPUT) throw Object.assign(new Error(`${name} is too long`), { status: 400 });
  return s;
}

function nonEmptyString(v, name) {
  if (typeof v !== 'string' || !v.trim()) throw new Error(`Model output missing ${name}`);
  return v.trim();
}

// P1 [model generate]~ : resume_1 + job_description_1 -> control_profile_1
export async function generateControlProfile({ resume, jobDescription }) {
  resume = req(resume, 'resume');
  jobDescription = req(jobDescription, 'job description');
  const prompt =
    `Write a professional profile (the summary paragraph at the top of a resume or LinkedIn "About" section) ` +
    `for this person, aimed at the target job. 80–150 words, first person implied (no "I"), plain prose, one paragraph.\n\n` +
    `<resume>\n${resume}\n</resume>\n\n<job_description>\n${jobDescription}\n</job_description>\n\n` +
    `Return JSON: {"control_profile": string}`;
  return callModelJson({ system: SYSTEM, prompt }, (o) => ({
    controlProfile: nonEmptyString(o.control_profile, 'control_profile'),
  }));
}

// P2 [model generate]~ : resume_1 + job_description_1 -> experience_statements_1* + rationales_1*
export async function generateExperienceStatements({ resume, jobDescription }) {
  resume = req(resume, 'resume');
  jobDescription = req(jobDescription, 'job description');
  const prompt =
    `From the resume, write exactly three short experience statements (one or two sentences each, at most 50 words) ` +
    `that each show a different strength of this person relevant to the target job. For each, give a rationale ` +
    `(2–3 sentences) explaining how the statement represents the person's strengths for this role, citing the ` +
    `resume evidence and the job requirement it matches.\n\n` +
    `<resume>\n${resume}\n</resume>\n\n<job_description>\n${jobDescription}\n</job_description>\n\n` +
    `Return JSON: {"items": [{"statement": string, "rationale": string}, ... exactly 3]}`;
  return callModelJson({ system: SYSTEM, prompt }, (o) => {
    if (!Array.isArray(o.items) || o.items.length !== 3) throw new Error('Model must return exactly three statements');
    return {
      experienceStatements: o.items.map((it, i) => nonEmptyString(it.statement, `statement ${i + 1}`)),
      rationales: o.items.map((it, i) => nonEmptyString(it.rationale, `rationale ${i + 1}`)),
    };
  });
}

// P3 [model modify]~ : resume_1 + job_description_1 + statement_1 + rationale_1 + iteration_history_2
//                      + regeneration_prompt_1 -> statement_1 + rationale_1 (loop back)
export async function reviseStatement({ resume, jobDescription, statement, rationale, iterationHistory, regenerationPrompt }) {
  resume = req(resume, 'resume');
  jobDescription = req(jobDescription, 'job description');
  statement = req(statement, 'statement');
  regenerationPrompt = req(regenerationPrompt, 'regeneration prompt');
  const hist = Array.isArray(iterationHistory) ? iterationHistory : [];
  const historyText = hist
    .map(
      (h) =>
        `Version ${h.version}: "${h.statement}"` +
        (h.rating != null ? `\n  rating: ${h.rating}/5` : '') +
        (h.feedback ? `\n  feedback: ${h.feedback}` : ''),
    )
    .join('\n');
  const prompt =
    `${regenerationPrompt}\n\n` +
    `<current_rationale>\n${rationale || ''}\n</current_rationale>\n\n` +
    `<iteration_history>\n${historyText}\n</iteration_history>\n\n` +
    `<resume>\n${resume}\n</resume>\n\n<job_description>\n${jobDescription}\n</job_description>\n\n` +
    `Write the revised statement (at most 50 words) and an updated rationale (2–3 sentences) explaining how it ` +
    `represents the person's strengths for the role and how it addresses the feedback.\n` +
    `Return JSON: {"statement": string, "rationale": string}`;
  return callModelJson({ system: SYSTEM, prompt }, (o) => ({
    statement: nonEmptyString(o.statement, 'statement'),
    rationale: nonEmptyString(o.rationale, 'rationale'),
  }));
}

// P4 [model compose]~ : control_profile_1 + accepted_statements_1* -> aligned_profile_1
export async function composeAlignedProfile({ controlProfile, acceptedStatements }) {
  controlProfile = req(controlProfile, 'control profile');
  if (!Array.isArray(acceptedStatements) || acceptedStatements.length !== 3)
    throw Object.assign(new Error('All three statements must be accepted first'), { status: 400 });
  const accepted = acceptedStatements.map((s, i) => req(s, `accepted statement ${i + 1}`));
  const prompt =
    `Combine the three accepted experience statements into one cohesive professional profile paragraph ` +
    `(80–150 words, no "I", plain prose). Every claim must come from the accepted statements; preserve their ` +
    `wording choices where possible. The original profile is given only as a reference for format and length; ` +
    `do not copy content from it that the accepted statements do not support.\n\n` +
    accepted.map((s, i) => `<accepted_statement n="${i + 1}">\n${s}\n</accepted_statement>`).join('\n') +
    `\n\n<original_profile>\n${controlProfile}\n</original_profile>\n\n` +
    `Return JSON: {"aligned_profile": string}`;
  return callModelJson({ system: SYSTEM, prompt }, (o) => ({
    alignedProfile: nonEmptyString(o.aligned_profile, 'aligned_profile'),
  }));
}
