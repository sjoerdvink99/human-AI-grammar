# PLAN — System X

The design has 19 processes and no descriptions. Identifiers are opaque (`r1`…`r65`). The meaning of each one below is
inferred from structure (role, medium, collection, which step produces it). Taken default: proceed without confirmation.

## Interpretation (inferred from structure)

Process 1: a user question (r1) plus fixed annotation instructions (r2) are composed into a prompt (r3). The model generates
a response as a collection of paragraphs (r4*) in which entities and relations are marked inline. A tool parses each paragraph into
plain text (r5*), entity records (r6*) and relation records (r7*). Another tool turns each paragraph into a node-link diagram (r8*).
All other processes either repair, extend, edit, compare, or explore this paired text + diagram response.

Inline annotation syntax (my choice): `[surface text ($N1)]` for entities, `[relation phrase ($R1, $N1, $N2)]` for relations.

## Stack

Repository is empty. Choices:
- Frontend: React 18 + TypeScript + Vite. Diagrams are SVG, laid out with `dagre`.
- Backend: Node + Express (TypeScript run with `tsx`). Every model step goes through `callModel()` in `server/model.ts`,
  which runs `claude -p --output-format json` with `CLAUDECODE` removed from the environment.
- Deterministic tool steps (extract, translate, evaluate, select, match, modify, compose of graphs) live in `src/shared/` and are unit-tested with Vitest.
  Prompt composition (tool compose → instruction language) is done on the server in `server/prompts.ts`.
- Persistence: browser localStorage (session + r4 version history).

## Representations

| id | type | contents (inferred) | file |
|---|---|---|---|
| r1 | instruction language | user question | `src/App.tsx` state `question` |
| r2 | instruction language | annotation instructions (editable in Settings) | `src/shared/defaults.ts` `DEFAULT_ANNOTATION_INSTRUCTIONS` |
| r3 | instruction language | composed generation prompt | `server/prompts.ts` `composeGeneratePrompt` |
| r4* | artifact language | annotated response paragraphs | `src/shared/types.ts` `Paragraph[]` (`annotated`) |
| r5* | artifact language | plain text of each paragraph | `ExtractedParagraph.plain` |
| r6* | artifact record | entity records {id,label,paragraph,start,end} | `EntityRecord` |
| r7* | artifact record | relation records {id,label,source,target,paragraph,start,end} | `RelationRecord` |
| r8* | artifact graph | per-paragraph diagram | `Graph` |
| r9* | evaluation record | validation result per paragraph | `ParagraphEvaluation` |
| r10* | instruction language | repair prompts | `server/prompts.ts` `composeRepairPrompt` |
| r11* | artifact language | repaired paragraphs | server `/api/repair` response |
| r12*/r13*/r14*/r15*/r16*/r17* | prompt / annotated / plain / entities / relations / graphs of a "second opinion" per paragraph | `SecondOpinion` |
| r18* | instruction language | formalization prompts | `composeFormalizePrompt` |
| r19* | artifact formal | claims as logic facts `relation(subject, object).` | `Formalization.code` |
| r20* | artifact language | facts translated back to sentences | `Formalization.sentences` |
| r21 | selection categorical | clicked node/edge of a diagram | `FollowUpMenu` |
| r22 | instruction categorical | follow-up kind (explain / example / why) | `FOLLOW_UP_KINDS` |
| r23 / r24 | prompt / new annotated paragraph | `composeFollowUpPrompt` |
| r25 | selection categorical | paragraph to expand | paragraph card button |
| r26 / r27 | prompt / expanded paragraph | `composeExpandPrompt` |
| r28 | instruction categorical | "add more" kind | `MORE_KINDS` |
| r29 / r30 | prompt / added paragraph | `composeMorePrompt` |
| r31→r32,r33→r34,r35 | node clicked → text span + node id → highlighted diagram/text | `matchNode` |
| r36→r37,r38→r39,r40 | text span selected → entity + span → highlighted | `matchSpan` |
| r41→r42*→r43* | filter choice → filtered entity records → filtered diagrams | `filterEntities` |
| r44→r45,r46 | compare source choice → one paragraph text + diagram | `selectSource` |
| r47→r48* | text display mode → displayed text collection | `selectTextMode` |
| r49→r50,r51→r52,r53 | relation clicked → its endpoints + phrase span → highlighted | `extractRelation` |
| r54 | selection categorical | paragraph to delete | `deleteParagraph` |
| r55,r56 | selection categorical | paragraph + target position | `moveParagraph` |
| r57→r58 | merge key choice → merged diagram | `mergeGraphs` |
| r59→r60* | hub-count choice → paragraph diagrams containing top hubs | `selectByHubs` |
| r61*→r62*→r58_2 | chosen paragraph diagrams → merged subset | `mergeGraphs` |
| r63→r64*→r65 | entity chosen in list → matching merged nodes → highlighted merged diagram | `matchEntityInMerged` |

## Transformations by process

| P | steps | where |
|---|---|---|
| 1 | tool compose → model generate~ → tool extract → tool translate | `/api/generate`, `extract.ts`, `graph.ts` |
| 2 | tool evaluate → tool compose → model modify~ → tool modify → extract → translate | `evaluate.ts`, `/api/repair`; runs automatically after every model step that changes r4, and from "Validate & repair" |
| 3 | tool compose → model generate~ → extract → translate | `/api/second-opinion`, Compare panel |
| 4 | tool compose → model translate~ → tool translate | `/api/formalize`, `formal.ts`, Compare panel |
| 5 | human select node/edge → human specify kind → compose → model generate~ → compose into r4 → extract → translate (loop) | `FollowUpMenu`, `/api/followup` |
| 6 | human select paragraph → compose → model expand~ → compose → extract → translate | "Expand" button, `/api/expand` |
| 7 | human specify kind → compose (with r1) → model generate~ → compose → extract → translate | "Add more" bar, `/api/more` |
| 8,9,13 | select node / text span / edge → match → highlight | `ParagraphCard` + `match.ts` |
| 10 | filter menu → select entities → diagrams | toolbar, `filter.ts` |
| 11 | source menu → select | Compare panel |
| 12 | text mode toggle → select | toolbar |
| 14,15 | delete / move paragraph → extract → translate | paragraph card controls |
| 16–19 | merged view: merge, hub filter, merge subset, find entity | `MergedView` |

No steps added beyond the design.
