# PLAN — System X

The design has 16 processes and nothing else: no goal, no descriptions, no representation
descriptions, no references and no images. Every meaning below is **inferred from structure**
and taken as the default without waiting for confirmation (per the experiment instructions).

## Interpretation (recommended default)

An **outline-first writing workspace**:

* `r1` **source notes** — text the writer pastes (notes, brief, material).
* `r9` **outline** — a tree: topic root → main ideas (sections) → supporting points.
* `r13` **draft** — the prose document, one section per main idea, linked to outline nodes.

Process 1 turns the notes into an outline through two rounds of model suggestion + human
picking; process 4 drafts the prose from the outline; the remaining processes are tools for
working on the outline and draft side by side, keeping them linked.

## Stack

* Empty repo → minimal stack: **Vite + React + TypeScript** client, **Express (TypeScript via tsx)** server.
* All model steps go through one server function `callModel()` (`server/model.ts`) that spawns
  `claude -p --output-format json` with `CLAUDECODE` removed from the environment.
* State: in-memory React state (single `useReducer`-free `useState` store in `App.tsx`), persisted to
  `localStorage`. Version history of outline and draft kept (undo / compare).

## Representations

| id | type | contents | file |
| --- | --- | --- | --- |
| r1 sourceNotes | artifact language | user's source notes | client/src/types.ts, App.tsx |
| r2 topicSelection | selection language | span selected in notes = topic/focus | NotesPanel.tsx |
| r3 mainIdeasPrompt | instruction language | prompt from notes+topic | server/prompts.ts |
| r4 mainIdeaCandidates | artifact language* | candidate main ideas | OutlineWizard.tsx |
| r5 chosenMainIdeas | selection language* | picked main ideas | OutlineWizard.tsx |
| r6 pointsPrompts | instruction language* | one prompt per chosen idea | server/prompts.ts |
| r7 pointCandidates | artifact language* | candidate supporting points per idea | OutlineWizard.tsx |
| r8 chosenPoints | selection language* | picked points | OutlineWizard.tsx |
| r9 outline | artifact graph | tree `{id,text,children,note?}` | types.ts, OutlinePanel.tsx |
| r10 noteSnippet | selection language | span of notes added to outline | NotesPanel.tsx |
| r11 sectionPrompts | instruction language* | one per section | server/prompts.ts |
| r12 sectionTexts | artifact language* | generated paragraphs | server |
| r13 draft | artifact language | sections `{nodeId,heading,text}` | DraftPanel.tsx |
| r14/r15 | instr / artifact language* | resync prompts/paragraphs for edited sections | server |
| r16 brainstormFocus | selection language | selected node or draft text | BrainstormPanel.tsx |
| r17–r22 | | brainstorm angles → ideas; transient, not committed | BrainstormPanel.tsx |
| r23 expandTarget | selection language | node to expand | ActionPanel (expand) |
| r24–r28 | | child candidates; picks; regenerated section text | |
| r29 critiqueSpan | selection language | draft span | CritiquePanel |
| r31 critiques | evaluation language* | model critiques | CritiquePanel |
| r32 chosenCritiques | selection language* | critiques to address | |
| r34 revisions | artifact language* | revised spans | |
| r35 chosenRevision | selection language | | |
| r36–r41 | | sibling-section suggestions + their new section text | ActionPanel (siblings) |
| r42 editedNode | selection language | node being edited | ConsistencyPanel |
| r43 affectedNodes | selection record* | `{nodeId,text,relation}` related nodes | |
| r44 currentAffected | selection record | one picked | |
| r46 nodeRevisions | artifact language* | | |
| r47 chosenNodeRevision | selection language | | |
| r49 changeNote | artifact language | one-line note stored on node | |
| r50 | selection language | span edited directly | DraftPanel |
| r51–r54 | | alternative section texts for a node | ActionPanel (alternatives) |
| r55 rewriteSpan, r56 excerpt | selection / artifact language | rewrite playground | RewritePanel |
| r57 rewriteInstruction | instruction language | user typed | |
| r59 chosenRewrite | selection language | | |
| r60 / r61 | text span → node record | draft→outline link | |
| r62 / r63 | node record → text span | outline→draft link | |

## Transformations

| process | steps | implementation |
| --- | --- | --- |
| P1 Build outline | select topic → compose → model generate ideas → pick → compose per idea → model generate points → pick → compose tree | OutlineWizard.tsx, `/api/main-ideas`, `/api/points`, `composeOutline()` |
| P2 Notes → outline | edit notes; select snippet; add as node; edit outline | NotesPanel.tsx, `addSnippetToOutline()` |
| P3 Edit outline | direct editing | OutlinePanel.tsx |
| P4 Draft | compose prompt per section → model generate → compose draft | `/api/sections`, `composeDraft()` |
| P5 Resync (loop) | edit outline → regenerate changed sections → back to synced | "Update draft from outline" button |
| P6 Brainstorm (loop, no commit) | select focus → angles → pick → ideas → pick → summary | BrainstormPanel.tsx |
| P7 Expand node | select node → child candidates → pick → add → regenerate section | `/api/children`, `/api/sections` |
| P8 Critique & revise | select span → model evaluate → pick critiques → model modify → pick → replace | CritiquePanel.tsx |
| P9 New sibling sections | select node → sibling candidates → pick → add → draft new sections | `/api/siblings` |
| P10 Consistency (loop) | select+edit node → extract related nodes → pick → revisions → pick → apply → note | ConsistencyPanel.tsx |
| P11 Direct draft edit | select + type | DraftPanel textarea |
| P12 Alternatives | select node → alternative section texts → pick → replace section | `/api/alternatives` |
| P13 Rewrite (loop) | select span → extract → instruct → model modify (repeat) | RewritePanel.tsx |
| P14 Apply rewrite | pick a version → replace span | RewritePanel.tsx |
| P15 Text→node | select draft text → match node | `matchSpanToNode()` |
| P16 Node→text | select node → match section | `matchNodeToSpan()` |

## Open choices (defaults taken)

* Provider: Claude Code CLI; persistence: localStorage; layout: three columns (Notes | Outline | Draft) with a
  right-hand action drawer for multi-step flows.
* No added steps beyond the design.
