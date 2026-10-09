// One function per model transformation in design.json, process 1.
// Each builds its prompt only from the representations of the preceding state.
import { callModel as defaultCallModel, parseJsonReply } from './llm.js';
import {
  requireText, validateActivityContext, validateFollowup, validateOptions,
  validateOption, validateProposal,
} from './validate.js';

export const SCRIPTED_TOPICS = [
  'current physical activity (what, how often, how long)',
  'goals (what the person wants to achieve and why)',
  'limitations (health, injuries, pain, energy, equipment, cost)',
  'routine (daily schedule, available time slots, work and family commitments)',
];

export const DEFAULT_ADVISOR_PROMPT = `You are a friendly, non-judgmental physical activity advisor supporting shared decision-making. \
You ask one question at a time, keep questions short and conversational, and never give medical diagnoses. \
Cover these scripted topics before making any recommendation:
${SCRIPTED_TOPICS.map((t, i) => `${i + 1}. ${t}`).join('\n')}`;

export const MAX_FOLLOWUPS = 8;

const ADVISOR_SYSTEM = 'You are the model component of a conversational physical activity advisor. Follow the output format exactly. Output only what is requested.';

function transcript(context) {
  return context.map((t, i) => `Q${i + 1}: ${t.question}\nA${i + 1}: ${t.answer}`).join('\n\n');
}

function optionText(o) {
  return `${o.title}: ${o.description}`;
}

export function makeOperations(callModel = defaultCallModel) {
  return {
    /** advisor_prompt_1 -> [model generate]~ -> intake_question_1 */
    async generateIntakeQuestion({ advisor_prompt }) {
      requireText(advisor_prompt, 'advisor_prompt');
      const text = await callModel({
        system: advisor_prompt,
        prompt: 'Start the conversation. Greet the participant in one short sentence and ask your opening question about their current physical activity. Output only the greeting and question as plain text.',
      });
      return { intake_question: requireText(text.trim(), 'intake_question') };
    },

    /** activity_context_1 -> [model generate]~ -> activity_context_1 + followup_question_1 */
    async generateFollowupQuestion({ advisor_prompt, activity_context }) {
      requireText(advisor_prompt, 'advisor_prompt');
      validateActivityContext(activity_context);
      const text = await callModel({
        system: advisor_prompt,
        prompt: `Conversation so far:\n\n${transcript(activity_context)}\n\n` +
          'Decide which of your scripted topics are already adequately covered by the participant\'s answers. ' +
          'If any topic is not yet covered, ask ONE short follow-up question about the most important uncovered topic ' +
          '(you may briefly acknowledge their last answer first). ' +
          'Respond with JSON only: {"covered_topics": [string], "uncovered_topics": [string], "all_covered": boolean, "question": string|null}. ' +
          'Set question to null only when all_covered is true.',
      });
      return validateFollowup(parseJsonReply(text));
    },

    /** activity_context_1 -> [model compose]~ -> activity_summary_1 */
    async composeActivitySummary({ activity_context }) {
      validateActivityContext(activity_context);
      const text = await callModel({
        system: ADVISOR_SYSTEM,
        prompt: `Here is an interview with a participant about their physical activity:\n\n${transcript(activity_context)}\n\n` +
          'Write a short summary addressed to the participant ("You ...") of what they shared, organized as four short paragraphs or bullet groups: ' +
          'Current activity, Goals, Limitations, Routine. Only use information they gave. Plain text, no more than 150 words.',
      });
      return { activity_summary: requireText(text.trim(), 'activity_summary') };
    },

    /** activity_summary_1 -> [model generate]~ -> (activity_options_1)* */
    async generateActivityOptions({ activity_summary }) {
      requireText(activity_summary, 'activity_summary');
      const text = await callModel({
        system: ADVISOR_SYSTEM,
        prompt: `Participant summary:\n\n${activity_summary}\n\n` +
          'Propose exactly three distinct, personalized physical activity options that fit this person\'s goals, limitations and routine. ' +
          'Each option must be concrete (activity, how often, how long, when). ' +
          'Respond with JSON only: {"options": [{"title": string, "description": string}, ...]} with exactly 3 options; description at most 60 words.',
      });
      return { activity_options: validateOptions(parseJsonReply(text).options) };
    },

    /** preferred_option_1 + preference_reason_1 -> [model generate]~ -> counterproposal_1 */
    async generateCounterproposal({ preferred_option, preference_reason }) {
      validateOption(preferred_option, 'preferred_option');
      requireText(preference_reason, 'preference_reason');
      const text = await callModel({
        system: ADVISOR_SYSTEM,
        prompt: `The participant chose this physical activity option:\n${optionText(preferred_option)}\n\n` +
          `Their reason: ${preference_reason}\n\n` +
          'As the advisor, acknowledge their reason and suggest an alternative: a variation or different option that may serve them better ' +
          '(e.g. more balanced intensity, more realistic schedule, better for their goals), while respecting what they value. ' +
          'Respond with JSON only: {"title": string, "description": string, "rationale": string}. ' +
          'description: the concrete plan (activity, frequency, duration, timing), at most 60 words. rationale: why you suggest it, at most 50 words, addressed to the participant.',
      });
      return { counterproposal: validateProposal(parseJsonReply(text)) };
    },

    /** counterproposal_1 + negotiation_response_1 -> [model modify]~ -> counterproposal_1 */
    async modifyCounterproposal({ counterproposal, negotiation_response }) {
      validateProposal(counterproposal);
      requireText(negotiation_response, 'negotiation_response');
      const text = await callModel({
        system: ADVISOR_SYSTEM,
        prompt: `You suggested this physical activity plan:\n${optionText(counterproposal)}\nYour rationale: ${counterproposal.rationale}\n\n` +
          `The participant replied: ${negotiation_response}\n\n` +
          'Negotiate toward a balanced decision: revise your suggestion to address their concerns while keeping what is beneficial. ' +
          'If they accept it, keep it (you may tidy it up). ' +
          'Respond with JSON only: {"title": string, "description": string, "rationale": string}. ' +
          'description: the concrete revised plan, at most 60 words. rationale: your reply to the participant explaining what you changed and why, at most 50 words.',
      });
      return { counterproposal: validateProposal(parseJsonReply(text)) };
    },

    /** agreed_option_1 -> [model compose]~ -> final_decision_1 */
    async composeFinalDecision({ agreed_option }) {
      validateOption(agreed_option, 'agreed_option');
      const text = await callModel({
        system: ADVISOR_SYSTEM,
        prompt: `The participant and advisor agreed on this physical activity plan:\n${optionText(agreed_option)}\n\n` +
          'Write a brief, encouraging summary of the agreed decision for the participant: what they will do, how often, how long, when, ' +
          'and one practical first step for this week. Plain text, at most 120 words.',
      });
      return { final_decision: requireText(text.trim(), 'final_decision') };
    },
  };
}

export const operations = makeOperations();
