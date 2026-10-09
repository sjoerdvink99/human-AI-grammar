// Offline stand-in for callModel (MOCK_MODEL=1). Used by tests and for UI work without the CLI.
import { SCHEMAS, QUALITY_CRITERIA } from './schemas.js';

export function mockResponse(schema, prompt) {
  const ids = [...prompt.matchAll(/^(q[a-z0-9]+)\b/gm)].map((m) => m[1]);
  const topics = [...prompt.matchAll(/^- (.+)$/gm)].map((m) => m[1]);
  switch (schema) {
    case SCHEMAS.contextSuggestions:
      return { suggestions: ['Target population: specify the age range.', 'Constraints: state the maximum survey length.'] };
    case SCHEMAS.questionnaire:
      return {
        title: 'Mock survey', introduction: 'Thank you for taking part.',
        questions: [
          { text: 'How often do you exercise?', type: 'single_choice', options: ['Never', 'Weekly', 'Daily'] },
          { text: 'How satisfied are you with your gym and its staff?', type: 'likert', options: ['Very dissatisfied', 'Dissatisfied', 'Neutral', 'Satisfied', 'Very satisfied'] },
          { text: 'What would help you exercise more?', type: 'open_ended', options: [] },
        ],
      };
    case SCHEMAS.rewordings:
      return { rewordings: ['Alternative wording A', 'Alternative wording B', 'Alternative wording C'] };
    case SCHEMAS.qualityChecks:
      return {
        summary: 'The question asks about two things.',
        checks: QUALITY_CRITERIA.map((c) => ({ criterion: c.id, passed: c.id !== 'double_barreled', severity: c.id === 'double_barreled' ? 'major' : 'none', rationale: c.id === 'double_barreled' ? 'Asks about gym and staff at once.' : '' })),
      };
    case SCHEMAS.rationales:
      return { rationales: [{ criterion: 'double_barreled', rationale: '"gym and its staff" combines two topics. Split into two questions.' }] };
    case SCHEMAS.checkRewordings:
      return { rewordings: [{ text: 'How satisfied are you with your gym?', type: 'likert', options: ['Very dissatisfied', 'Dissatisfied', 'Neutral', 'Satisfied', 'Very satisfied'], addresses: ['double_barreled'], explanation: 'Removed the second topic.' }] };
    case SCHEMAS.topics:
      return { topics: ['Exercise habits', 'Satisfaction', 'Barriers', 'Demographics'] };
    case SCHEMAS.topicAssignments:
      return { assignments: ids.map((id, i) => ({ questionId: id, topics: [topics[i % Math.max(1, topics.length - 1)]].filter(Boolean) })) };
    case SCHEMAS.additionSuggestions:
      return { suggestions: [{ text: 'What is your age group?', type: 'single_choice', options: ['18-29', '30-49', '50+'], rationale: 'Covers demographics.' }] };
    case SCHEMAS.deletionSuggestions:
      return { suggestions: ids.length ? [{ questionId: ids[0], reason: 'Redundant.' }] : [] };
    default:
      throw new Error('mock: unknown schema');
  }
}
