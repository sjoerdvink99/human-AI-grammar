# PLAN — implementing "System X" from design.json

The design has no goal, no descriptions and no representation descriptions: only five
anonymous processes (`r1` … `r20`). The structure is used as-is; the *meaning* of each
identifier is inferred below and is the main open decision (recorded again in NOTES.md).

## Interpretation (inferred, default taken)

An **illustrated-story studio**. `r1` is a story text shared by every process. The story is
broken into scenes in a scene graph (`r2`) whose nodes carry illustrations (`r3*`).
Process 1 captions a scene, process 2 is a writing assistant, process 3 is an
illustration-editing studio (request → matched passages → expanded prompt → refined
prompt → mode → composed render request → image variants), process 4 lets the user
hand-edit the refined prompt and have the model re-align it, process 5 picks the
winning variant.

Because no image model is available, the visual medium is **SVG**: model_2 is a
separate "illustrator" configuration of the Claude CLI that returns SVG markup.

## Representations

| id | role / medium | state name | contents | file |
|---|---|---|---|---|
| r1 | artifact language | `story` | story text; paragraphs separated by blank lines | `shared/types.ts`, `src/components/StoryEditor.tsx` |
| r2 | artifact graph | `storyGraph` | `{nodes: Scene[], links: {source,target,label}[]}`; a Scene = id, title, paragraph range, illustrationId | `shared/types.ts`, `src/components/Storyboard.tsx` |
| r3 | artifact visual * | `illustrations` | gallery of `{id, svg, sceneId, createdAt}` | same |
| r4 | selection categorical | `sceneSelection` | id of one scene node | `Storyboard.tsx` |
| r5 | artifact language | `scenePassage` | paragraphs of r1 belonging to the selected scene | `server/tools.ts` |
| r6 | artifact visual | `sceneIllustration` | that scene's SVG | `server/tools.ts` |
| r7 | artifact language | `sceneCaption` | picture-book caption/narration that ties passage and picture together | `server/processes.ts` |
| r8 | instruction language | `writingRequest` | what to write (continue, rewrite, describe …) | `src/components/WritingAssistant.tsx` |
| r9 | artifact language | `generatedText` | new text produced from r1 + r8 | `server/processes.ts` |
| r10 | instruction record | `artDirection` | `{style, palette[], mood, characters: CharacterProfile[]}` | `src/components/ArtDirection.tsx` |
| r11 | artifact visual | `baseIllustration` | the illustration being edited (the current scene's picture) | `Studio.tsx` |
| r12 | instruction record | `focus` | `{characters: CharacterProfile[]}` chosen from r10's cast | `Studio.tsx` |
| r13 | instruction language | `editRequest` | user's request for the change | `Studio.tsx` |
| r14 | artifact language * | `matchedPassages` | story passages (verbatim from r1) relevant to r13/r12 | `server/processes.ts` |
| r15 | instruction language | `expandedPrompt` | detailed illustration prompt | `server/processes.ts` |
| r16 | instruction language | `refinedPrompt` | prompt made consistent with r10 + r12 and concise; versions kept | `server/processes.ts` |
| r17 | selection categorical | `editMode` | `subtle` / `moderate` / `reimagine` | `Studio.tsx` |
| r18 | instruction record | `renderRequest` | `{baseSvg, prompt, style, palette, mode, variantCount}` | `server/tools.ts` |
| r19 | artifact visual * | `variants` | N SVG variants of r11 | `server/processes.ts` |
| r20 | artifact visual | `chosenIllustration` | the picked variant; written back to the scene (becomes r3 item / next r11) | `Studio.tsx` |

## Transformations

| process | step | actor/op | implementation |
|---|---|---|---|
| P1 | 1 | human select | click scene node in graph → `sceneSelection` (`Storyboard.tsx`) |
| P1 | 2 | tool_1 select | `selectScene()` (`server/tools.ts`) |
| P1 | 3 | model_1 generate~ | `generateSceneCaption()` (`server/processes.ts`) |
| P2 | 1 | human specify | request field + presets (`WritingAssistant.tsx`) |
| P2 | 2 | model_1 generate~ | `generateText()` |
| P3 | 1 | human select | character chips from r10 cast (`Studio.tsx`) |
| P3 | 2 | human specify | edit-request textarea |
| P3 | 3 | model_1 match | `matchPassages()` – validated: each passage must occur verbatim in r1 |
| P3 | 4 | model_1 expand~ | `expandPrompt()` |
| P3 | 5 | model_1 modify~ | `refinePrompt()` |
| P3 | 6 | human select | edit-mode toggle |
| P3 | 7 | tool_2 compose | `composeRenderRequest()` |
| P3 | 8 | model_2 modify~ | `renderVariants()` (separate illustrator config) |
| P3 | 9 | human modify (loop) | "Revise request" button: edit r13 and run again; earlier rounds kept |
| P4 | 1 | human modify | editable refined-prompt textarea (r16_2) |
| P4 | 2 | model_1 modify~ (loop) | `realignPrompt()` → new r16 version; history kept |
| P5 | 1 | human select | click a variant → "Use this" → `chosenIllustration` |

Steps 3–5 of P3 are chained behind one "Draft prompt" button, each shown with its own status.

## Images
None in the design.

## Open choices and defaults taken
- Stack: Node 20 + Express (TypeScript via tsx) backend, React + Vite + TypeScript frontend, Vitest tests.
- Model provider: Claude Code CLI (`claude -p --output-format json`, `CLAUDECODE` removed), behind `callModel()` in `server/llm.ts`.
- Visual medium: SVG produced by the model; rendered through `<img src=data:…>` after sanitising.
- Persistence: a single JSON file `data/project.json`, seeded with a demo story.
- Layout: left column = story (r1) + writing assistant (P2); right = tabs Storyboard (P1) / Studio (P3–P5) / Art direction (r10).
