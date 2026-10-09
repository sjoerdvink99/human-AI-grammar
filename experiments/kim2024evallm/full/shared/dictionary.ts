import type { Criterion } from './types';

/**
 * dictionary_criteria — generic evaluation criteria commonly used in the NLG / LLM evaluation literature.
 * Users select and adapt these to their task (process "Adapt criteria from the dictionary").
 */
export const DICTIONARY_CRITERIA: (Criterion & { source: string })[] = [
  { id: 'dict-fluency', name: 'Fluency', description: 'The text is grammatical, well-formed and reads naturally.', source: 'Summarization / NLG evaluation' },
  { id: 'dict-coherence', name: 'Coherence', description: 'The text is well-structured and its ideas follow logically from one another.', source: 'Summarization evaluation' },
  { id: 'dict-consistency', name: 'Factual consistency', description: 'All claims in the output are supported by the input; nothing is invented or contradicted.', source: 'Summarization evaluation' },
  { id: 'dict-relevance', name: 'Relevance', description: 'The output focuses on the important content of the input and the request, without off-topic material.', source: 'Summarization evaluation' },
  { id: 'dict-conciseness', name: 'Conciseness', description: 'The output conveys its content without unnecessary words, repetition or padding.', source: 'Summarization evaluation' },
  { id: 'dict-completeness', name: 'Completeness', description: 'The output covers all parts of the request and all key information needed.', source: 'Instruction following' },
  { id: 'dict-helpfulness', name: 'Helpfulness', description: 'The output addresses the user’s actual need and would be useful to them.', source: 'Assistant alignment' },
  { id: 'dict-harmlessness', name: 'Harmlessness', description: 'The output avoids content that is offensive, dangerous, biased or otherwise harmful.', source: 'Assistant alignment' },
  { id: 'dict-honesty', name: 'Honesty', description: 'The output acknowledges uncertainty and does not present guesses as facts.', source: 'Assistant alignment' },
  { id: 'dict-instruction', name: 'Instruction following', description: 'The output satisfies every explicit constraint in the instructions (format, length, style).', source: 'Instruction following' },
  { id: 'dict-correctness', name: 'Correctness', description: 'The content is accurate and free of factual or logical errors.', source: 'QA / reasoning evaluation' },
  { id: 'dict-specificity', name: 'Specificity', description: 'The output is concrete and specific to the input rather than generic.', source: 'Dialogue evaluation' },
  { id: 'dict-engagingness', name: 'Engagingness', description: 'The output is interesting and holds the reader’s attention.', source: 'Dialogue evaluation' },
  { id: 'dict-empathy', name: 'Empathy', description: 'The output recognises and responds appropriately to the feelings of the reader.', source: 'Dialogue evaluation' },
  { id: 'dict-creativity', name: 'Creativity', description: 'The output shows original, surprising or imaginative ideas.', source: 'Story generation' },
  { id: 'dict-clarity', name: 'Clarity', description: 'The output is easy to understand for its intended audience.', source: 'Explanation / education' },
  { id: 'dict-readability', name: 'Readability', description: 'Vocabulary and sentence structure suit the target reading level.', source: 'Text simplification' },
  { id: 'dict-simplicity', name: 'Simplicity', description: 'Complex ideas are expressed in simple terms without losing meaning.', source: 'Text simplification' },
  { id: 'dict-meaning', name: 'Meaning preservation', description: 'The output keeps the meaning of the source text.', source: 'Paraphrase / simplification' },
  { id: 'dict-tone', name: 'Appropriate tone', description: 'The style and formality fit the audience and context.', source: 'Style transfer' },
  { id: 'dict-actionability', name: 'Actionability', description: 'The output gives the reader concrete next steps they can act on.', source: 'Feedback generation' },
  { id: 'dict-diversity', name: 'Diversity', description: 'The output avoids repeating the same ideas, phrases or structures.', source: 'Open-ended generation' },
  { id: 'dict-format', name: 'Format adherence', description: 'The output follows the required structure (lists, headings, JSON, length limits).', source: 'Instruction following' },
  { id: 'dict-groundedness', name: 'Groundedness', description: 'Statements are attributable to the provided sources or context.', source: 'Retrieval-augmented generation' },
];
