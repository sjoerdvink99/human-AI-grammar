// Shapes of the representations and validators for generative outputs.
// Shared by server and browser (pure ES module).

export const QUESTION_TYPES = ['single_choice', 'multiple_choice', 'likert', 'rating', 'open_ended'];

export const QUALITY_CRITERIA = [
  { id: 'leading', label: 'Leading wording' },
  { id: 'double_barreled', label: 'Double-barreled' },
  { id: 'ambiguous', label: 'Ambiguous or vague' },
  { id: 'jargon', label: 'Jargon / complex language' },
  { id: 'negative_wording', label: 'Negative / double negative' },
  { id: 'loaded', label: 'Loaded or sensitive wording' },
  { id: 'response_options', label: 'Response options (exhaustive, exclusive, balanced)' },
  { id: 'length', label: 'Too long' },
];

export const CONTEXT_FIELDS = [
  { id: 'title', label: 'Project title', multiline: false },
  { id: 'objective', label: 'Research objective', multiline: true },
  { id: 'targetPopulation', label: 'Target population', multiline: true },
  { id: 'researchQuestions', label: 'Research questions', multiline: true },
  { id: 'constraints', label: 'Constraints (length, mode, language…)', multiline: true },
  { id: 'notes', label: 'Other notes', multiline: true },
];

export function emptyContext() {
  return Object.fromEntries(CONTEXT_FIELDS.map((f) => [f.id, '']));
}

const questionSchema = {
  type: 'object',
  properties: {
    text: { type: 'string' },
    type: { type: 'string', enum: QUESTION_TYPES },
    options: { type: 'array', items: { type: 'string' } },
  },
  required: ['text', 'type', 'options'],
};

export const SCHEMAS = {
  contextSuggestions: {
    type: 'object',
    properties: { suggestions: { type: 'array', items: { type: 'string' } } },
    required: ['suggestions'],
  },
  questionnaire: {
    type: 'object',
    properties: {
      title: { type: 'string' },
      introduction: { type: 'string' },
      questions: { type: 'array', items: questionSchema },
    },
    required: ['title', 'introduction', 'questions'],
  },
  rewordings: {
    type: 'object',
    properties: { rewordings: { type: 'array', items: { type: 'string' } } },
    required: ['rewordings'],
  },
  qualityChecks: {
    type: 'object',
    properties: {
      checks: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            criterion: { type: 'string', enum: QUALITY_CRITERIA.map((c) => c.id) },
            passed: { type: 'boolean' },
            severity: { type: 'string', enum: ['none', 'minor', 'major'] },
            rationale: { type: 'string' },
          },
          required: ['criterion', 'passed', 'severity', 'rationale'],
        },
      },
      summary: { type: 'string' },
    },
    required: ['checks', 'summary'],
  },
  rationales: {
    type: 'object',
    properties: {
      rationales: {
        type: 'array',
        items: {
          type: 'object',
          properties: { criterion: { type: 'string' }, rationale: { type: 'string' } },
          required: ['criterion', 'rationale'],
        },
      },
    },
    required: ['rationales'],
  },
  checkRewordings: {
    type: 'object',
    properties: {
      rewordings: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            ...questionSchema.properties,
            addresses: { type: 'array', items: { type: 'string' } },
            explanation: { type: 'string' },
          },
          required: ['text', 'type', 'options', 'addresses', 'explanation'],
        },
      },
    },
    required: ['rewordings'],
  },
  topics: {
    type: 'object',
    properties: { topics: { type: 'array', items: { type: 'string' } } },
    required: ['topics'],
  },
  topicAssignments: {
    type: 'object',
    properties: {
      assignments: {
        type: 'array',
        items: {
          type: 'object',
          properties: { questionId: { type: 'string' }, topics: { type: 'array', items: { type: 'string' } } },
          required: ['questionId', 'topics'],
        },
      },
    },
    required: ['assignments'],
  },
  additionSuggestions: {
    type: 'object',
    properties: {
      suggestions: {
        type: 'array',
        items: {
          type: 'object',
          properties: { ...questionSchema.properties, rationale: { type: 'string' } },
          required: ['text', 'type', 'options', 'rationale'],
        },
      },
    },
    required: ['suggestions'],
  },
  deletionSuggestions: {
    type: 'object',
    properties: {
      suggestions: {
        type: 'array',
        items: {
          type: 'object',
          properties: { questionId: { type: 'string' }, reason: { type: 'string' } },
          required: ['questionId', 'reason'],
        },
      },
    },
    required: ['suggestions'],
  },
};

// ---------- validation / normalisation of generative outputs ----------

const str = (v) => (typeof v === 'string' ? v.trim() : '');
const strList = (v) => (Array.isArray(v) ? v.map(str).filter(Boolean) : []);

export function normalizeQuestion(q, id) {
  const type = QUESTION_TYPES.includes(q?.type) ? q.type : 'open_ended';
  let options = type === 'open_ended' ? [] : strList(q?.options);
  if (type === 'rating' && options.length === 0) options = ['1', '2', '3', '4', '5'];
  const text = str(q?.text);
  if (!text) return null;
  if (['single_choice', 'multiple_choice', 'likert'].includes(type) && options.length < 2) return null;
  return { id, text, type, options };
}

let idCounter = 0;
export function newQuestionId() {
  idCounter += 1;
  return `q${Date.now().toString(36)}${idCounter}`;
}

export function validateQuestionnaire(raw) {
  const questions = (Array.isArray(raw?.questions) ? raw.questions : [])
    .map((q) => normalizeQuestion(q, newQuestionId()))
    .filter(Boolean);
  if (questions.length === 0) throw new Error('Generated questionnaire has no valid questions');
  return { title: str(raw?.title) || 'Untitled questionnaire', introduction: str(raw?.introduction), questions };
}

export function validateQuestionnaireShape(q) {
  if (!q || !Array.isArray(q.questions)) throw new Error('questionnaire must have questions[]');
  return q;
}

export function validateContext(ctx) {
  const out = emptyContext();
  for (const k of Object.keys(out)) out[k] = typeof ctx?.[k] === 'string' ? ctx[k] : '';
  return out;
}

export function dedupe(list) {
  const seen = new Set();
  return list.filter((s) => {
    const k = s.toLowerCase();
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}
