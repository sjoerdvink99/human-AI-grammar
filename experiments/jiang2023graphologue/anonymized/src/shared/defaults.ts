/** r2: annotation instructions composed with the user question (r1) into r3. Editable in Settings. */
export const DEFAULT_ANNOTATION_INSTRUCTIONS = `Annotate the response inline so it can be turned into node-link diagrams:
- Mark every key entity (concept, object, person, event, quantity) as [surface text ($N1)], [surface text ($N2)], ...
- Ids are global across the WHOLE response: number entities continuously ($N1, $N2, ... across all paragraphs) and never restart at $N1 in a new paragraph.
- When the same entity is mentioned again, in the same or a later paragraph, reuse its id: [it ($N1)].
- Mark every relation phrase that connects two entities as [relation phrase ($R1, $N1, $N2)], where the relation goes from the first entity to the second.
- Every relation must refer to entities that are marked somewhere in the response.
- Keep annotations non-nested. Do not annotate inside an annotation.
- Each paragraph should have between 2 and 8 entities and at least 1 relation.

Example paragraph:
[Photosynthesis ($N1)] [takes place in ($R1, $N1, $N2)] the [chloroplasts ($N2)] of plant cells, where [it ($N1)] [converts ($R2, $N1, $N3)] [light energy ($N3)] [into ($R3, $N3, $N4)] [chemical energy ($N4)].`;

/** r22: follow-up kinds offered when a node or edge is selected (process 5). */
export const FOLLOW_UP_KINDS = {
  explain: "Explain this in more depth",
  example: "Give a concrete example",
  why: "Why does this matter?",
} as const;
export type FollowUpKind = keyof typeof FOLLOW_UP_KINDS;

/** r28: kinds of additional content for the whole response (process 7). */
export const MORE_KINDS = {
  continue: "Continue the answer",
  examples: "Add examples",
  counterpoints: "Add caveats and counterpoints",
  summary: "Add a summary",
} as const;
export type MoreKind = keyof typeof MORE_KINDS;

/** r41: entity filters (process 10). */
export const FILTERS = {
  all: "All entities",
  connected: "Hide isolated entities",
  shared: "Only entities shared across paragraphs",
} as const;
export type FilterMode = keyof typeof FILTERS;

/** r47: text display modes (process 12). */
export const TEXT_MODES = {
  marked: "Plain text with marks",
  annotated: "Annotated source",
} as const;
export type TextMode = keyof typeof TEXT_MODES;

/** r44: comparison sources (process 11). */
export const SOURCES = {
  primary: "Primary response",
  second: "Second opinion",
  formal: "Formalized claims",
} as const;
export type SourceKind = keyof typeof SOURCES;
