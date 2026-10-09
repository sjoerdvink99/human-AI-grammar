# PLAN — implementing "System X" from design.json

The design has no goal, description, representation descriptions, references or images.
Only the seven process expressions are given, with opaque identifiers (r1 … r38).
So every representation's content is inferred from its role, its medium, and its position in the flow.
This plan records the interpretation. As instructed, I take my own recommended defaults and do not wait for confirmation.

## Interpretation (the application as a whole)

A **visual concept studio**: it turns a creative brief into short concept ideas. The user picks one, and the system
develops it into a scene, renders an image, captions it, edits it through a loop, and writes post copy for it.
A second entry point starts from an uploaded image instead of a brief. A third builds a reusable
profile (brand or persona) from a document and runs idea generation against it.

- Processes 1 → 2 → (3 loop, 4): the **Brief** flow, from brief to ideas to concept to image, then edit and copy.
- Process 5: the **Remix** flow, which starts from an uploaded image and an instruction and ends with an edited image.
- Processes 6 → 7: the **Profile** flow, from a document to a profile record, then ideas and an expanded concept.

The models have no image generator. So **every visual artifact is SVG**, written by the model. An uploaded raster
image is wrapped in an SVG as a locked `<image id="base">` layer. model_7 can then "modify" it by adding overlays,
filters and shapes. All model steps go through one function, `callModel()` in `server/llm.ts`, which runs
`claude -p --output-format json` with `CLAUDECODE` removed from the environment.

## Representations

| id | type (role medium) | contents (inferred) | file |
|---|---|---|---|
| r1 | instruction language | creative brief written by the user | `src/flows/BriefFlow.tsx` (state `brief`) |
| r2 | artifact record | `TermRecord`: candidate terms extracted deterministically `{source, terms:[{term,count,firstIndex}]}` | `shared/types.ts`, `server/tool.ts` |
| r3 | label numeric | per-term **relevance** to the brief, 0–1 | `shared/types.ts` (`TermScores.relevance`) |
| r4 | label numeric | per-term **visual concreteness** (how drawable), 0–1 | `shared/types.ts` (`TermScores.concreteness`) |
| r5 | selection record | `{terms[], rationale}`: the **subject** terms chosen from r2 | `shared/types.ts` (`TermSelection`) |
| r6 | selection record | `{terms[], rationale}`: the **metaphor/source** terms chosen from r2 | same |
| r7 | artifact language * | 6 one-line concept ideas that blend subject with metaphor | `BriefFlow` (`ideas`) |
| r8 | selection language | the idea the user picked | `BriefFlow` (`pickedIdea`) |
| r9 | artifact language | developed concept paragraph | `BriefFlow` (`concept`) |
| r10 | artifact language | concrete visual scene description (composition, objects, colours) | `BriefFlow` (`scene`) |
| r11 | instruction language | user style/direction notes | `BriefFlow` (`styleNotes`) |
| r12 | instruction language | positive image prompt | `BriefFlow` (`imagePrompt`) |
| r13 | instruction language | negative prompt (what to avoid) | `BriefFlow` (`negativePrompt`) |
| r14 | artifact visual | generated image (SVG), with version history kept for compare/revert | `BriefFlow` (`imageVersions`) |
| r15 | artifact language | caption/description of the image | `BriefFlow` (`caption`) |
| r16 | instruction language | user edit request | `EditLoop.tsx` |
| r17 | artifact language | elaborated edit description | `EditLoop.tsx` |
| r18 | selection categorical | edit type ∈ {add, remove, recolor, restyle, reposition, replace} | `shared/types.ts` (`EDIT_TYPES`) |
| r19 | instruction language | precise edit instruction for the image editor | `EditLoop.tsx` |
| r20 | instruction language | copy request (platform, tone, length) | `CopyPanel.tsx` |
| r21 | artifact language * | candidate post copy texts | `CopyPanel.tsx` |
| r22 | artifact visual | uploaded image (wrapped as SVG) | `RemixFlow.tsx` |
| r23 | instruction language | what the user wants to do with the image | `RemixFlow.tsx` |
| r2_2, r3_2, r4_2, r5_2 | as r2–r5 | same types, computed for the remix instruction | `RemixFlow.tsx` |
| r24 | artifact language | description of the uploaded image | `RemixFlow.tsx` |
| r25 | artifact language * | edit ideas for the image | `RemixFlow.tsx` |
| r26 | selection language | picked edit idea | `RemixFlow.tsx` |
| r27 | artifact language | elaborated edit | `RemixFlow.tsx` |
| r28 | selection categorical | edit type (same set as r18) | `RemixFlow.tsx` |
| r29 | instruction language | precise edit instruction | `RemixFlow.tsx` |
| r30 | artifact visual | remixed image (SVG) | `RemixFlow.tsx` |
| r31 | artifact language | pasted source document (brand guide, about page, bio…) | `ProfileFlow.tsx` |
| r32 | artifact record | `Profile {name, summary, audience, values[], tone, keywords[], palette[]}` | `shared/types.ts` |
| r33 | instruction language | request against the profile | `ProfileFlow.tsx` |
| r34 | artifact record | `TermRecord` extracted from r33 + r32 (tool_1) | `server/tool.ts` |
| r35 | selection record | `TermSelection` chosen from r34 | `ProfileFlow.tsx` |
| r36 | artifact language * | ideas for the profile | `ProfileFlow.tsx` |
| r37 | selection language | picked idea | `ProfileFlow.tsx` |
| r38 | artifact language | expanded concept | `ProfileFlow.tsx` |

## Transformations (process order)

| process | step | actor op | function (server/ops.ts unless noted) | endpoint |
|---|---|---|---|---|
| 1 | r1 → r2 | tool_1 extract | `tool1Extract()` in `server/tool.ts` | `POST /api/tool1/extract` |
| 1 | → r3,r4 | model_1 assign | `model1Assign()` | `POST /api/model1/assign` |
| 1 | → r5,r6 | model_1 select | `model1SelectPair()` | `POST /api/model1/select-pair` |
| 1 | → r7* | model_2 generate ~ | `model2GenerateIdeas()` | `POST /api/model2/generate` |
| 2 | r7* → r8 | human select | idea cards in `IdeaList.tsx` | — |
| 2 | → r9 | model_2 expand ~ | `model2Expand()` | `POST /api/model2/expand` |
| 2 | → r10 | model_3 expand ~ | `model3ExpandScene()` | `POST /api/model3/expand-scene` |
| 2 | → r11 | human specify | style notes textarea | — |
| 2 | → r12,r13 | model_4 translate ~ | `model4TranslatePrompts()` | `POST /api/model4/translate-prompts` |
| 2 | → r14 | model_6 generate ~ | `model6GenerateImage()` | `POST /api/model6/generate` |
| 2 | → r15 | model_8 translate ~ | `model8Describe()` | `POST /api/model8/describe` |
| 3 | r14 → r16 | human specify | edit request field in `EditLoop.tsx` | — |
| 3 | → r17 | model_3 expand ~ | `model3ExpandEdit()` | `POST /api/model3/expand-edit` |
| 3 | → r18 | model_4 select | `model4SelectEditType()` | `POST /api/model4/select-edit-type` |
| 3 | → r19 | model_4 translate ~ | `model4TranslateEdit()` | `POST /api/model4/translate-edit` |
| 3 | → r14 | model_7 modify ~ (loop) | `model7Modify()` | `POST /api/model7/modify` |
| 4 | r14+r15 → r20 | human specify | copy request field in `CopyPanel.tsx` | — |
| 4 | → r21* | model_3 generate ~ | `model3GenerateCopy()` | `POST /api/model3/generate-copy` |
| 5 | r22+r23 → r2_2 | tool_1 extract | `tool1Extract()` | as above |
| 5 | → r24 | model_8 translate ~ | `model8Describe()` | as above |
| 5 | → r3_2,r4_2 | model_1 assign | `model1Assign()` (with r24 as context) | as above |
| 5 | → r5_2 | model_1 select | `model1SelectOne()` | `POST /api/model1/select-one` |
| 5 | → r25* | model_2 generate ~ | `model2GenerateEditIdeas()` | `POST /api/model2/generate-edit-ideas` |
| 5 | → r26 | human select | idea cards | — |
| 5 | → r27 | model_3 expand ~ | `model3ExpandEdit()` | as above |
| 5 | → r28 | model_4 select | `model4SelectEditType()` | as above |
| 5 | → r29 | model_4 translate ~ | `model4TranslateEdit()` | as above |
| 5 | → r30 | model_7 modify ~ | `model7Modify()` | as above |
| 6 | r31 → r32 | model_5 extract ~ | `model5ExtractProfile()` | `POST /api/model5/extract` |
| 7 | r32+r33 → r34 | tool_1 extract | `tool1Extract()` (instruction + profile keywords) | as above |
| 7 | → r35 | model_1 select | `model1SelectOne()` | as above |
| 7 | → r36* | model_2 generate ~ | `model2GenerateIdeas()` (one selection + profile) | as above |
| 7 | → r37 | human select | idea cards | — |
| 7 | → r38 | model_3 expand ~ | `model3ExpandConcept()` | `POST /api/model3/expand-concept` |

Model roles (`model_1` … `model_8`) each have their own system prompt in `server/roles.ts`. The same role keeps the same
system prompt across operations. Each operation has its own task prompt.

## Images

The design lists none.

## Open choices and defaults taken

- Stack: Vite + React + TypeScript frontend, Express + TypeScript (tsx) backend, Vitest tests.
- Model provider: the local `claude` CLI through `callModel()`. It can be swapped by replacing that one function.
- Persistence: in-memory React state only. Image version history is kept in the session. Profiles are saved to localStorage.
- Layout: a top tab bar for three modes (Brief, Remix, Profile). Each flow is a vertical stepper of cards, with the image workspace on the right.
- Automatic chaining: model steps that follow each other without a human step run automatically in sequence, with a status for each step.
  Human steps stop the chain.
- No steps are added beyond the design.
