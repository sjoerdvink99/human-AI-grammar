// Fixed set of relation classes (relation_class: label categorical).
// Each class belongs to one of tool_2's learning patterns.

export const RELATION_CLASSES = [
  'is_a',
  'part_of',
  'example_of',
  'has_property',
  'used_for',
  'causes',
  'prerequisite_of',
  'contrasts_with',
] as const;

export type RelationClass = (typeof RELATION_CLASSES)[number];

export type LearningPattern = 'superordinate' | 'correlative' | 'derivative' | 'combinatorial';

export const LEARNING_PATTERNS: LearningPattern[] = ['superordinate', 'correlative', 'derivative', 'combinatorial'];

export interface RelationInfo {
  label: string;
  /** phrase used in "head <phrase> tail" */
  phrase: string;
  description: string;
  pattern: Exclude<LearningPattern, 'combinatorial'>;
}

export const RELATION_INFO: Record<RelationClass, RelationInfo> = {
  is_a: { label: 'is a', phrase: 'is a kind of', description: 'head is a subtype / instance category of tail', pattern: 'superordinate' },
  part_of: { label: 'part of', phrase: 'is part of', description: 'head is a component of tail', pattern: 'superordinate' },
  example_of: { label: 'example of', phrase: 'is an example of', description: 'head is a concrete example illustrating tail', pattern: 'derivative' },
  has_property: { label: 'has property', phrase: 'has the property', description: 'head has attribute / characteristic tail', pattern: 'derivative' },
  used_for: { label: 'used for', phrase: 'is used for', description: 'head is applied to achieve tail', pattern: 'derivative' },
  causes: { label: 'causes', phrase: 'causes', description: 'head leads to / results in tail', pattern: 'correlative' },
  prerequisite_of: { label: 'prerequisite of', phrase: 'is a prerequisite for', description: 'understanding head is needed before tail', pattern: 'correlative' },
  contrasts_with: { label: 'contrasts with', phrase: 'contrasts with', description: 'head and tail are compared or opposed', pattern: 'correlative' },
};

export function isRelationClass(x: unknown): x is RelationClass {
  return typeof x === 'string' && (RELATION_CLASSES as readonly string[]).includes(x);
}

export const RELATION_COLORS: Record<RelationClass, string> = {
  is_a: '#4c6ef5',
  part_of: '#228be6',
  example_of: '#12b886',
  has_property: '#40c057',
  used_for: '#82c91e',
  causes: '#fa5252',
  prerequisite_of: '#fd7e14',
  contrasts_with: '#be4bdb',
};
