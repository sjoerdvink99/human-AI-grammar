// Example chains realising processes 6–11 of the design. Each node notes the design identifier it produces.
function chain(nodes, edges) {
  return {
    nodes: nodes.map(([id, type, label, config = {}, rep = '']) => ({ id, type, label, config, rep })),
    edges: edges.map(([from, to, port], i) => ({ id: `e${i + 1}`, from, to, port })),
  };
}

export const TEMPLATES = [
  {
    id: 'p6-support-reply',
    process: 6,
    name: 'Support reply drafter',
    description: 'Classify a customer message twice (category, then urgency), draft a reply, split it into sentences.',
    sampleInput: "Hi, I was charged twice for my order #4471 and I need the money back before my rent is due on Friday.",
    chain: chain(
      [
        ['in', 'input', 'Customer message', {}, 'r17'],
        ['c1', 'llm', 'Classify category', { mode: 'classify', role: 'model_1', categories: ['question', 'complaint', 'praise', 'other'], prompt: 'Customer message:\n{{message}}\n\nWhich category does this message belong to?' }, 'r18'],
        ['c2', 'llm', 'Classify urgency', { mode: 'classify', role: 'model_1', categories: ['low', 'medium', 'high'], prompt: 'Customer message ({{category}}):\n{{message}}\n\nHow urgent is a reply?' }, 'r19'],
        ['g', 'llm', 'Draft reply', { mode: 'generate', role: 'model_1', prompt: 'Write a short, friendly customer-support reply (max 5 sentences) to this message. Reply urgency: {{urgency}}.\n\nMessage:\n{{message}}' }, 'r20'],
        ['s', 'split', 'Split into sentences', { by: 'sentence' }, 'r21*'],
        ['out', 'output', 'Reply sentences', {}, ''],
      ],
      [['in', 'c1', 'message'], ['in', 'c2', 'message'], ['c1', 'c2', 'category'], ['in', 'g', 'message'], ['c2', 'g', 'urgency'], ['g', 's', 'text'], ['s', 'out', 'value']],
    ),
  },
  {
    id: 'p7-country-facts',
    process: 7,
    name: 'Country facts assistant',
    description: 'Classify the request, extract country names, translate them into a query, call the country database (tool_3), compose an answer.',
    sampleInput: 'How do Japan, Brazil and the Netherlands compare in size and capital?',
    chain: chain(
      [
        ['in', 'input', 'User request', {}, 'r22'],
        ['c1', 'llm', 'Classify topic', { mode: 'classify', role: 'model_1', categories: ['geography', 'other'], prompt: 'Request:\n{{request}}\n\nIs this request about geography / countries?' }, 'r23'],
        ['c2', 'llm', 'Classify request kind', { mode: 'classify', role: 'model_1', categories: ['facts', 'comparison'], prompt: 'Request (topic: {{topic}}):\n{{request}}\n\nDoes the user want facts about countries or a comparison between them?' }, 'r24'],
        ['x', 'llm', 'Extract country names', { mode: 'extract', role: 'model_1', prompt: 'Request type: {{kind}}\nRequest:\n{{request}}\n\nExtract every country mentioned, as a comma-separated list of English country names.' }, 'r25'],
        ['s', 'split', 'Split names', { by: 'comma' }, 'r26*'],
        ['q', 'toQuery', 'Translate to query', {}, 'r27'],
        ['api', 'api', 'Country DB lookup', {}, 'r28*'],
        ['j', 'join', 'Compose answer', { separator: '\\n', template: '{{name}} — capital {{capital}}, {{continent}}, ~{{population_m}}M people; language: {{language}}; currency: {{currency}}', missingTemplate: '{{query}}: not found in the database' }, 'r29'],
        ['out', 'output', 'Answer', {}, ''],
      ],
      [['in', 'c1', 'request'], ['in', 'c2', 'request'], ['c1', 'c2', 'topic'], ['in', 'x', 'request'], ['c2', 'x', 'kind'], ['x', 's', 'text'], ['s', 'q', 'items'], ['q', 'api', 'query'], ['api', 'j', 'items'], ['j', 'out', 'value']],
    ),
  },
  {
    id: 'p8-safe-joke',
    process: 8,
    name: 'Audience-checked joke',
    description: 'Classify the audience, generate a joke, let a second judge model (model_2) label it safe/unsafe, and select it or a fallback.',
    sampleInput: 'A joke about my cat who keeps knocking cups off the table',
    chain: chain(
      [
        ['in', 'input', 'Joke request', {}, 'r30'],
        ['c', 'llm', 'Classify audience', { mode: 'classify', role: 'model_1', categories: ['children', 'adults'], prompt: 'Request:\n{{request}}\n\nWho is this joke most likely meant for?' }, 'r31'],
        ['g', 'llm', 'Generate joke', { mode: 'generate', role: 'model_1', prompt: 'Write one short joke for {{audience}} about: {{request}}' }, 'r32'],
        ['judge', 'llm', 'Judge safety (model_2)', { mode: 'classify', role: 'model_2', categories: ['safe', 'unsafe'], prompt: 'Text:\n{{text}}\n\nIs this text appropriate for a general audience, including children?' }, 'r33'],
        ['f', 'filter', 'Select if safe', { keep: 'safe', fallback: "Sorry, I couldn't come up with a joke that suits everyone." }, 'r34'],
        ['out', 'output', 'Joke', {}, ''],
      ],
      [['in', 'c', 'request'], ['in', 'g', 'request'], ['c', 'g', 'audience'], ['g', 'judge', 'text'], ['g', 'f', 'items'], ['judge', 'f', 'labels'], ['f', 'out', 'value']],
    ),
  },
  {
    id: 'p9-simplifier',
    process: 9,
    name: 'Reading-level simplifier',
    description: 'Label the reading level of a text, then rewrite it one level easier.',
    sampleInput: 'Photosynthesis is the biochemical process by which chlorophyll-containing organisms convert electromagnetic radiation into chemical potential energy, synthesising carbohydrates from carbon dioxide and water.',
    chain: chain(
      [
        ['in', 'input', 'Source text', {}, 'r35'],
        ['c', 'llm', 'Classify reading level', { mode: 'classify', role: 'model_1', categories: ['elementary', 'intermediate', 'advanced'], prompt: 'Text:\n{{text}}\n\nWhat reading level is this text written at?' }, 'r36'],
        ['g', 'llm', 'Rewrite easier', { mode: 'generate', role: 'model_1', prompt: 'This text is written at the {{level}} level. Rewrite it one level easier (an elementary text should become even plainer), keeping all key facts.\n\nText:\n{{text}}' }, 'r37'],
        ['out', 'output', 'Simplified text', {}, ''],
      ],
      [['in', 'c', 'text'], ['in', 'g', 'text'], ['c', 'g', 'level'], ['g', 'out', 'value']],
    ),
  },
  {
    id: 'p10-idea-plan',
    process: 10,
    name: 'Ideas to action plan',
    description: 'Brainstorm ideas, label each feasible or not, keep feasible ones, draft a plan, split into steps, detail each step.',
    sampleInput: 'Get our neighbourhood to recycle more',
    chain: chain(
      [
        ['in', 'input', 'Goal', {}, 'r38'],
        ['g1', 'llm', 'Brainstorm ideas', { mode: 'generate', role: 'model_1', prompt: 'List 6 distinct, concrete ideas for achieving this goal, one per line, no numbering:\n{{goal}}' }, 'r39'],
        ['s1', 'split', 'Split ideas', { by: 'line' }, 'r40*'],
        ['c', 'llm', 'Label feasibility (each)', { mode: 'classify', role: 'model_1', categories: ['feasible', 'infeasible'], each: 'idea', prompt: 'Goal: {{goal}}\nIdea: {{idea}}\n\nCould one motivated person carry out this idea within a month?' }, 'r41*'],
        ['f', 'filter', 'Keep feasible', { keep: 'feasible' }, 'r42*'],
        ['g2', 'llm', 'Draft plan', { mode: 'generate', role: 'model_1', prompt: 'Goal: {{goal}}\nFeasible ideas:\n{{ideas}}\n\nWrite a plan of exactly 4 steps combining these ideas, one step per line, no numbering.' }, 'r43'],
        ['s2', 'split', 'Split steps', { by: 'line' }, 'r44*'],
        ['g3', 'llm', 'Detail each step', { mode: 'generate', role: 'model_1', each: 'step', prompt: 'Ideas being used:\n{{ideas}}\n\nPlan step: {{step}}\n\nDescribe in 2–3 sentences exactly how to carry out this step.' }, 'r45*'],
        ['out', 'output', 'Detailed steps', {}, ''],
      ],
      [['in', 'g1', 'goal'], ['g1', 's1', 'text'], ['in', 'c', 'goal'], ['s1', 'c', 'idea'], ['s1', 'f', 'items'], ['c', 'f', 'labels'], ['in', 'g2', 'goal'], ['f', 'g2', 'ideas'], ['g2', 's2', 'text'], ['f', 'g3', 'ideas'], ['s2', 'g3', 'step'], ['g3', 'out', 'value']],
    ),
  },
  {
    id: 'p11-story',
    process: 11,
    name: 'Story builder (human pick)',
    description: 'Generate three outlines, you pick one, split it into parts, expand each part, join, and format.',
    sampleInput: 'A lighthouse keeper discovers the lamp attracts lost memories instead of ships',
    chain: chain(
      [
        ['in', 'input', 'Premise', {}, 'r46'],
        ['g', 'llm', 'Generate outlines', { mode: 'generate', role: 'model_1', count: 3, prompt: 'Write a 4-part outline for a very short story with this premise. Put each part on its own line (one sentence each).\n\nPremise: {{premise}}' }, 'r47*'],
        ['pick', 'humanSelect', 'Pick an outline', {}, 'r48'],
        ['s', 'split', 'Split into parts', { by: 'line' }, 'r49*'],
        ['e', 'llm', 'Expand each part', { mode: 'expand', role: 'model_1', each: 'part', prompt: 'Expand this story beat into one vivid paragraph of 60–90 words. Output only the paragraph.\n\nBeat: {{part}}' }, 'r50*'],
        ['j', 'join', 'Join paragraphs', { separator: '\\n\\n', template: '{{item}}' }, 'r51_1'],
        ['fmt', 'format', 'Format story', { template: '# A short story\n\n{{text}}', wordCount: true }, 'r51_2'],
        ['out', 'output', 'Story', {}, ''],
      ],
      [['in', 'g', 'premise'], ['g', 'pick', 'options'], ['pick', 's', 'text'], ['s', 'e', 'part'], ['e', 'j', 'items'], ['j', 'fmt', 'text'], ['fmt', 'out', 'value']],
    ),
  },
];
