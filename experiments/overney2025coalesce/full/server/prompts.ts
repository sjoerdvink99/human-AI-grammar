// tool_1 (prompting library): deterministic prompt composition.
// Each model operation in the design has exactly one prompt builder here, built only from the
// representations present in the state before that operation.
import type { Cell, ProjectContext, Questionnaire, QualityDimension, Rationale } from "../shared/schemas.js";

export function contextBlock(ctx: ProjectContext): string {
  return [
    `Project title: ${ctx.title}`,
    `Type: ${ctx.guideType}`,
    `Engagement goals: ${ctx.goals}`,
    `Decisions the results will inform: ${ctx.decisions}`,
    `Community: ${ctx.community}`,
    `Mode: ${ctx.mode}; target length: ${ctx.targetMinutes} minutes`,
    `Other logistics: ${ctx.logistics}`,
  ].join("\n");
}

function cellLine(c: Cell): string {
  if (c.kind === "text") return `  [text ${c.id}] ${c.text}`;
  const opts = c.options?.length ? ` | options: ${c.options.join("; ")}` : "";
  return `  [question ${c.id}] (${c.format ?? "open"}, ${c.timeEstimateSec ?? 0}s) ${c.text}${opts}`;
}

export function questionnaireOutline(q: Questionnaire): string {
  return [
    `Questionnaire: ${q.title}`,
    ...q.sections.flatMap((s) => [`Section ${s.id}: ${s.title}`, ...s.cells.map(cellLine)]),
  ].join("\n");
}

// ---------------- process 1: model_2 generate context_suggestions ----------------
export const SYSTEM_CONTEXT_COACH =
  "You help civic leaders plan community engagement projects. You suggest concrete details they could add to their planning answers. You never invent facts about their project; you suggest what kind of detail to add, phrased as short prompts or example sentences they could adapt.";

export function contextSuggestionPrompt(ctx: ProjectContext, field: string, label: string): string {
  return `Here is the project context so far:\n${contextBlock(ctx)}\n\nThe user is answering the question "${label}". Their current answer is:\n"""${String(
    ctx[field as keyof ProjectContext] ?? ""
  )}"""\n\nGive 3 short, specific suggestions (one sentence each) for making this answer more detailed and useful for designing a ${ctx.guideType}. Each suggestion should be something the user could add to the answer.`;
}

// ---------------- process 2: tool_1 compose draft_prompt ----------------
export const SYSTEM_DRAFTER =
  "You are an expert in survey methodology and participatory community engagement. You write clear, inclusive, unbiased questionnaires for civic projects.";

export function composeDraftPrompt(ctx: ProjectContext, guidance: string): string {
  return `Write a first draft of a ${ctx.guideType} for the following project.

PROJECT CONTEXT
${contextBlock(ctx)}

DESIGN GUIDANCE
${guidance}

OUTPUT REQUIREMENTS
- Give the questionnaire a title.
- Organize it into 3–6 sections with clear titles.
- Each section contains cells. A cell is either kind "text" (introductions, instructions, transitions, interviewer probes) or kind "question".
- For every question give: the wording, a response format (one of: open, single choice, multiple choice, scale, yes/no), options for single choice / multiple choice / scale, a time estimate in seconds, and a one- or two-sentence explanation of why this question is included and how it serves the goals.
- Text cells also get a time estimate in seconds (time to read or say them) but no format.
- The total of all time estimates should be close to ${ctx.targetMinutes} minutes (${ctx.targetMinutes * 60} seconds).`;
}

// ---------------- process 4: model_2 generate rewordings ----------------
export const SYSTEM_REWORDER =
  "You are an editor of community surveys and interview guides. You reword questions so they are clear, neutral, and fit their context, while keeping the information the question collects.";

export function rewordPrompt(ctx: ProjectContext, question: Cell, neighbors: Cell[]): string {
  return `PROJECT CONTEXT\n${contextBlock(ctx)}\n\nNEIGHBORING QUESTIONS (for flow and to avoid overlap)\n${
    neighbors.map((n) => "- " + n.text).join("\n") || "(none)"
  }\n\nQUESTION TO REWORD (${question.format ?? "open"})\n"${question.text}"\n\nWrite exactly 3 alternative wordings of this question. They must ask for the same information and stay compatible with the response format, but each should take a noticeably different approach (e.g., simpler, warmer, more concrete). Return only the question wordings, without response options or scale labels.`;
}

// ---------------- process 5: model_2 generate custom_rewordings ----------------
export function customRewordPrompt(ctx: ProjectContext, question: Cell, request: string, neighbors: Cell[]): string {
  return `PROJECT CONTEXT\n${contextBlock(ctx)}\n\nNEIGHBORING QUESTIONS\n${
    neighbors.map((n) => "- " + n.text).join("\n") || "(none)"
  }\n\nORIGINAL QUESTION (${question.format ?? "open"})\n"${question.text}"\n\nTHE USER'S REWORDING REQUEST\n"${request}"\n\nWrite exactly 3 alternative wordings that carry out the user's request while retaining the relevant aspects of the original question (its topic, intent, and response format, unless the request says otherwise). Return only the question wordings, without response options or scale labels.`;
}

// ---------------- process 6: model_2 evaluate quality_checks (three classifiers) ----------------
export const SYSTEM_CLASSIFIER =
  "You are a strict but fair survey methodologist who classifies a single question for one specific issue. Only flag real issues that would affect respondents' answers or understanding.";

const CRITERIA: Record<QualityDimension, string> = {
  readability:
    "READABILITY: Flag the question if it is hard to read for a general community audience: long or complex sentences, jargon, acronyms, technical or bureaucratic terms, double negatives, or a reading level above about 8th grade.",
  bias:
    "BIAS: Flag the question if it is leading, loaded, or assumption-laden: it suggests a preferred answer, uses emotionally charged words, presumes facts about the respondent, presents unbalanced options, or could feel exclusionary to some community members.",
  specificity:
    "SPECIFICITY: Flag the question if it is vague or ambiguous: unclear time frame, place, or subject; asks about more than one thing at once (double-barrelled); or uses terms that respondents could interpret differently.",
};

export function classifyPrompt(dim: QualityDimension, question: Cell): string {
  return `${CRITERIA[dim]}\n\nQUESTION (${question.format ?? "open"}${
    question.options?.length ? "; options: " + question.options.join("; ") : ""
  })\n"${question.text}"\n\nDecide whether to flag this question for ${dim}. Give a brief technical rationale for your decision.`;
}

// ---------------- process 6: model_2 modify raw_rationales → rationales ----------------
export const SYSTEM_EXPLAINER =
  "You explain survey-writing feedback to civic leaders who are not survey experts. You are friendly, concrete, and brief.";

export function explainPrompt(questionText: string, raw: Rationale[]): string {
  return `A question was flagged by automated checks.\n\nQUESTION\n"${questionText}"\n\nTECHNICAL RATIONALES\n${raw
    .map((r) => `- ${r.dimension}: ${r.text}`)
    .join("\n")}\n\nRephrase each rationale into a plain-language explanation (1–2 sentences) that tells the user what the problem is and why it matters for the people answering. Keep the same dimension for each.`;
}

// ---------------- process 7: model_1 generate check_rewordings ----------------
export function improvePrompt(questionText: string, format: string | undefined, rationales: Rationale[]): string {
  return `QUESTION\n"${questionText}" (format: ${format ?? "open"})\n\nISSUES FOUND\n${rationales
    .map((r) => `- ${r.dimension}: ${r.text}`)
    .join("\n")}\n\nWrite exactly 3 alternative questions that fix these issues while collecting the same information. For each alternative, list which issue dimensions it addresses (readability, bias, specificity — only those listed above) and give a one-sentence explanation of what changed. Write only the question wording; do not put response options or scale labels inside the question text.`;
}

// ---------------- process 8: model_1 generate topics ----------------
export const SYSTEM_TOPICS =
  "You are a community engagement strategist who identifies the subject areas a questionnaire should cover.";

export function topicsPrompt(ctx: ProjectContext): string {
  return `PROJECT CONTEXT\n${contextBlock(ctx)}\n\nList 4–8 topics that a ${ctx.guideType} for this project could potentially cover. Topics should be short noun phrases (1–4 words), distinct from each other, and specific to this project (e.g., "Park safety", "Transit access", "Respondent demographics").`;
}

// ---------------- process 8: model_1 assign topic_assignments ----------------
export function assignPrompt(q: Questionnaire, topics: string[]): string {
  return `TOPICS\n${topics.map((t) => "- " + t).join("\n")}\n\n${questionnaireOutline(
    q
  )}\n\nClassify every question cell (not text cells) into one or more of the TOPICS above. Use the exact topic strings. If a question fits none, give an empty list. Return one assignment per question, using its id (e.g. c_abc1234).`;
}

// ---------------- process 10: model_1 generate addition_suggestions ----------------
export function additionPrompt(ctx: ProjectContext, q: Questionnaire, topic: string, topicQuestions: Cell[]): string {
  return `PROJECT CONTEXT\n${contextBlock(ctx)}\n\nCURRENT QUESTIONNAIRE\n${questionnaireOutline(
    q
  )}\n\nTOPIC TO STRENGTHEN: "${topic}"\nQuestions currently covering this topic:\n${
    topicQuestions.map((c) => "- " + c.text).join("\n") || "(none)"
  }\n\nSuggest 3 new questions that would improve coverage of "${topic}" without duplicating existing questions. For each: wording, response format (open, single choice, multiple choice, scale, yes/no), options if the format needs them, a short explanation of what it adds, a time estimate in seconds, and the id of the existing section where it fits best (one of: ${q.sections
    .map((s) => s.id)
    .join(", ")}).`;
}

// ---------------- process 11: model_1 evaluate deletion_suggestions ----------------
export function deletionPrompt(ctx: ProjectContext, q: Questionnaire, topic: string, topicQuestions: Cell[]): string {
  return `PROJECT CONTEXT\n${contextBlock(ctx)}\n\nCURRENT QUESTIONNAIRE\n${questionnaireOutline(
    q
  )}\n\nTOPIC TO TRIM: "${topic}"\nQuestions in this topic:\n${topicQuestions
    .map((c) => `- [${c.id}] (${c.timeEstimateSec ?? 0}s) ${c.text}`)
    .join("\n")}\n\nIdentify which of these questions (at most ${Math.max(
    1,
    topicQuestions.length - 1
  )}) could be removed with the least loss of information for the goals — e.g., redundant, low-value, or answerable elsewhere. For each, give its id, a reason, and the estimated seconds saved (its time estimate). If none should be removed, return an empty list.`;
}
