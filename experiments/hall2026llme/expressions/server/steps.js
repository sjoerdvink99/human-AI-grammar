// [model …] steps. Each builds its prompt only from the representations in the preceding state.
import { callModel, extractJson } from './model.js';
import { composeRegenerationPrompt, validateStatements, validateStatement, validateProfile } from './tools.js';

const SYSTEM = 'You are a careful career writing assistant. Never invent employers, titles, dates, metrics, or skills that are not supported by the resume. Respond only with what is asked.';

const inputs = (resume, jobDescription) =>
  `<resume>\n${resume}\n</resume>\n\n<job_description>\n${jobDescription}\n</job_description>`;

/** Process 1: resume + job_description -> [model generate]~ -> control_profile */
export async function generateControlProfile({ resume, jobDescription }) {
  const prompt = `${inputs(resume, jobDescription)}

Write a professional profile (a 3–5 sentence summary paragraph) for this candidate, tailored to the job description.
Return only the profile paragraph as plain text, no heading.`;
  return { controlProfile: validateProfile(await callModel({ system: SYSTEM, prompt })) };
}

/** Process 2: resume + job_description -> [model generate]~ -> experience_statements* + rationales* */
export async function generateExperienceStatements({ resume, jobDescription }) {
  const prompt = `${inputs(resume, jobDescription)}

Write 5 experience statements (resume bullet points, one sentence each, starting with an action verb) that present the candidate's real experience from the resume in the terms of the job description.
For each, give a rationale: which job requirement it addresses and which part of the resume supports it.
Return JSON only: {"statements":[{"statement":"...","rationale":"..."}]}`;
  const text = await callModel({ system: SYSTEM, prompt });
  return { statements: validateStatements(extractJson(text)) };
}

/**
 * Process 3: [tool compose] then [model modify]~.
 * resume + job_description + statement + rationale + iteration_history + rating + revision_feedback
 */
export async function modifyStatement({ resume, jobDescription, statement, rationale, rating, revisionFeedback, history }) {
  const { regenerationPrompt, history: history2 } = composeRegenerationPrompt({ statement, rationale, rating, revisionFeedback, history });
  const prompt = `${inputs(resume, jobDescription)}

${regenerationPrompt}

Keep it one sentence, grounded in the resume. Also give an updated rationale.
Return JSON only: {"statement":"...","rationale":"..."}`;
  const revised = validateStatement(extractJson(await callModel({ system: SYSTEM, prompt })));
  history2.versions.push({ text: revised.text, rationale: revised.rationale });
  return { statement: revised.text, rationale: revised.rationale, history: history2, regenerationPrompt };
}

/** Process 4: control_profile + accepted_statements* -> [model compose]~ -> aligned_profile */
export async function composeAlignedProfile({ controlProfile, acceptedStatements }) {
  const prompt = `<control_profile>\n${controlProfile}\n</control_profile>

<accepted_experience_statements>
${acceptedStatements.map((s) => `- ${s}`).join('\n')}
</accepted_experience_statements>

Rewrite the control profile into a new professional profile (3–5 sentences) that is aligned with the accepted experience statements: emphasise what they emphasise, use their wording where natural, and drop claims they do not support.
Return only the profile paragraph as plain text, no heading.`;
  return { alignedProfile: validateProfile(await callModel({ system: SYSTEM, prompt })) };
}
