# PLAN — System X (news article → video premise → script → visuals → storyboard)

The design has no goal, descriptions, representation descriptions, references, or images.
From the identifiers it is read as: **a tool that turns a news article into a short narrative
video**. A model extracts news information, the user picks a framing, the model drafts a
premise the user edits, then a script that is checked against the premise (highlighted spans);
then visual details and character/background images; finally shots and a storyboard.

Stack (empty repo → proposed minimal stack, default accepted):
Vite + React + TypeScript frontend, Express + TypeScript backend (run with `tsx`),
Vitest for the deterministic tool steps. Every model step calls `callModel()` in
`server/llm.ts`, which shells out to `claude -p --output-format json` with `CLAUDECODE`
removed from the environment.

## Representations

| Identifier | Type | Contents (inferred) | File |
| --- | --- | --- | --- |
| article | `string` | pasted news article text | `shared/types.ts`, `src/App.tsx` |
| news_information | `NewsInformation` record | headline, summary, who/what/when/where/why/how, key_facts[], quotes[], stakeholders[] | `shared/types.ts` |
| framing | `Framing` categorical | one of human_interest, conflict, economic_consequences, responsibility, morality, explanatory | `shared/types.ts` |
| premise (v1, v2) | `Premise` record | title, logline, framing, angle, audience, tone, duration_seconds, key_messages[], characters[{name, role, description}], setting | `shared/types.ts` |
| script_prompt | `string` | composed instruction for the script model | `shared/tools.ts` |
| script (v1, v2) | `string` | screenplay-style script (SCENE headings, NARRATOR / character lines) | `src/process1/ScriptStep.tsx` |
| matched_spans (v1, v2) | `MatchedSpan[]` | exact script substrings linked to a premise element (key message, character, setting, angle) | `shared/types.ts` |
| highlighted_script (v1, v2) | rendered view | script with coloured marks per premise element + coverage legend | `shared/tools.ts` (`translateHighlight`), `src/components/HighlightedScript.tsx` |
| visual_details (v1, v2) | `VisualDetails` record | style, palette, characters[{name, appearance, clothing}], backgrounds[{name, description, lighting}] | `shared/types.ts` |
| image_prompts (v1, v2) | `ImagePrompt[]` | one prompt per character and per background | `shared/tools.ts` |
| character_images, background_images (v1, v2) | `GeneratedImage[]` | SVG images (model_3) | `src/process2/VisualsStep.tsx` |
| shot_descriptions | `ShotDescription[]` | shot number, background, characters, camera, action, narration/dialogue, duration | `shared/types.ts` |
| shot_image_prompts | `ImagePrompt[]` | per shot, includes reference SVGs of the chosen background/characters | `shared/tools.ts` |
| shot_images | `GeneratedImage[]` | SVG per shot | `src/process3/StoryboardStep.tsx` |
| storyboard | `Storyboard` multimodal | shots: image + description + narration, exportable as HTML | `shared/tools.ts` (`composeStoryboard`) |

## Transformations

| # | Actor op | Function / component | File |
| --- | --- | --- | --- |
| P1.1 | model_1 extract~ | `extractNewsInformation` / `POST /api/extract` | `server/steps.ts` |
| P1.2 | human select | framing buttons | `src/process1/FramingStep.tsx` |
| P1.3 | model_1 generate~ | `generatePremise` / `POST /api/premise` | `server/steps.ts` |
| P1.4 | human modify | premise form editor | `src/process1/PremiseStep.tsx` |
| P1.5 | tool compose | `composeScriptPrompt` | `shared/tools.ts` |
| P1.6 | model_1 generate~ | `generateScript` / `POST /api/script` | `server/steps.ts` |
| P1.7 / P1.10 | model_2 match | `matchSpans` / `POST /api/match` (+ substring validation) | `server/steps.ts` |
| P1.8 / P1.11 | tool translate | `translateHighlight` + `HighlightedScript` | `shared/tools.ts` |
| P1.9 | human modify | script textarea editor | `src/process1/ScriptStep.tsx` |
| P2.1 | model_1 generate~ | `generateVisualDetails` / `POST /api/visual-details` | `server/steps.ts` |
| P2.2 / P2.5 | tool compose | `composeImagePrompts` | `shared/tools.ts` |
| P2.3 / P2.6 | model_3 generate~ | `generateImage` / `POST /api/image` (SVG) | `server/steps.ts` |
| P2.4 | human modify | visual details editor | `src/process2/VisualsStep.tsx` |
| P3.1 | model_1 generate~ | `generateShots` / `POST /api/shots` | `server/steps.ts` |
| P3.2 | tool compose | `composeShotImagePrompts` | `shared/tools.ts` |
| P3.3 | model_3 generate~ | `generateImage` / `POST /api/image` | `server/steps.ts` |
| P3.4 | tool compose | `composeStoryboard` + HTML export | `shared/tools.ts` |

## Images
None in the design.

## Open choices (defaults taken)
- Model provider: Claude Code CLI behind `callModel()`; model_1 = `sonnet`, model_2 = `haiku`, model_3 = `sonnet` (env-overridable).
- Image generation (model_3): no image API is available, so model_3 generates **SVG illustrations** through the same CLI. Swappable in `generateImage`.
- Persistence: browser localStorage of the whole project state; no database.
- Layout: single page, four tabs (1 Article & premise, 2 Script, 3 Visuals, 4 Storyboard), each step a card.
- No steps are added beyond the design.
