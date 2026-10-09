# NOTES — decisions the design did not determine

The design gave 8 process expressions with descriptions. It gave no representation descriptions, references, or images. Everything below is my choice.

## Stack and libraries
- Node 20 with the built-in `http` module and no npm dependencies. The frontend is plain HTML/CSS/vanilla JS with no build step. I chose this to keep the experiment small and runnable without installs.
- Tests use `node --test` and cover prompt composition and output parsing only. There are no browser/UI tests.
- Model provider: the Claude Code CLI (`claude -p --output-format json`, `CLAUDECODE` unset). It runs with `--tools ""`, `--no-session-persistence`, a custom short `--system-prompt`, and an empty temporary cwd so project files don't leak into context. The model is the CLI default; the `MODEL` env var overrides it. Timeout is 120 s. All of this is in `lib/model.js` → `callModel(prompt)`.

## Layout and styling
- Two columns. The left column is a large serif textarea holding the story; it is the main artifact view. The right sidebar (400 px) holds the controls in three groups: "Start a story", "Writing controls", and "Ask about your story". Below them is a stack of result panels.
- Purple accent, a light paper background, and a Georgia serif for story text.
- Below the editor, a status line shows the current selection or cursor position. A textarea cannot highlight a span after it loses focus, so this line stands in for that.

## Interaction details
- **Selection** (`cursor`, `*_span`): the browser textarea selection. Buttons that need a span are disabled until text is highlighted. "Generate text" uses the caret (`selectionEnd`).
- **Results ("rounds")**: each generative request opens a panel in the sidebar with a loading spinner, then the candidates. It also has ↻ Regenerate (same inputs), ✕ dismiss, and a collapsible view of the exact prompt. Earlier panels stay visible but dimmed, so rounds can be compared.
- **Candidate counts**: 3 for continuations, alternatives, elaborations, and rewrites; 5 for suggested requests; 1 for opening and custom output (the design has no `*` on those).
- **Choosing and editing (process 4)**: click a card to select it. Its text becomes `contentEditable` (the human modify step), with *Replace*/*Insert* and *Cancel* buttons. I used the same card mechanism for continuations, elaborations, rewrites, the opening, and custom/follow-up outputs. For processes 2, 5, 6, and 7 the design stops at the model output and has no explicit insert step. I added insertion so the outputs are usable, reusing process 4's select→modify affordance. This is the main place where I added interaction beyond the expressions.
- **Where text is inserted**: continuations go at the cursor position captured at request time. Elaborations go directly after the selected span. Replacements and rewrites replace the span. The opening becomes the story if it is empty; otherwise it is prepended. Custom and follow-up output goes at the current caret. A space is added automatically when needed.
- **Stale targets**: if the writer edited the story while a request was running, the span is found again by text match, or the cursor by the 60 characters before it. If that fails, an alert asks them to regenerate.
- **Versions (story_1 → story_2)**: every model-assisted insertion pushes the previous story onto a history stack, and *Undo* restores it. Typing relies on the textarea's native undo. The story and history persist in `localStorage`.
- **Process 8 trigger**: clicking a suggested question submits it immediately through the same related-example method as process 7, as the description says ("automatically submits"). The question is not editable first.
- Enter submits the rewrite and custom request fields.

## Data formats
- API: `POST /api/{seed|continue|replace|elaborate|rewrite|custom|meta}` with JSON bodies:
  - `{writingPrompt}`, `{story, cursor:{pos}}`, `{story, span:{start,end}}`, `{story, span, styleRequest}`, `{story, request}`, `{story}`.
  - Responses are `{prompt, items[]}`, `{prompt, opening}`, or `{prompt, text}`. Errors are `{error}`, with status 400 for invalid input and 502 for model failures.
- Spans are character offsets into the story string. The server rejects spans that are empty or out of range.
- The model is asked to return `{"items":[…]}` or `{"text":"…"}`. The parser strips code fences, extracts the JSON, removes duplicates and empty items, and caps the count. If the output isn't JSON, it falls back to splitting lines.

## Model prompts (lib/compose.js)
- **Context**: up to 3000 characters before the target and 1000 after. The cursor is marked `[CURSOR]` and the selected span is wrapped in `{{ }}`.
- **Seed**: 3 few-shot pairs of writing prompt → opening sentence. The example stories are my own.
- **Continue**: zero-shot instructions; each continuation is 1–3 sentences matching tense and voice.
- **Replace, Elaborate, Rewrite**: few-shot examples with 3 candidates each. I first had fewer examples per case, and the model then returned fewer candidates, so I raised them to 3. Rewrite examples use "more melodramatic", "more formal", and "from the cat's point of view".
- **Custom / follow-up**: 4 examples of *different* story tasks (a question, a naming, a description, a line of dialogue), so the model can generalize to any request, as the process 7 description says.
- **Meta**: 2 example stories, each with 5 probing questions, then the current story.

## Verification
- `npm test`: 6/6 pass. `npm run check`: syntax OK.
- Every API endpoint was called against the real CLI (with `MODEL=haiku`) and returned valid output. The invalid-span case was correctly rejected.
- The browser UI was served and checked for syntax, but I did not click through it with an automated browser.

## Did the design remind me of a published system?
Yes. It closely matches **Wordcraft** (Yuan, Coenen, Reif & Ippolito, "Wordcraft: Story Writing With Large Language Models", IUI 2022, Google). Wordcraft had controls to start a story, continue, replace, elaborate, and rewrite ("more melodramatic"), free-form requests, and "what could I ask" meta-prompting, all built on few-shot "dialog-style" prompting of LaMDA. I did not look it up. The following choices came from my memory of it rather than from the design:
- The control names "Elaborate selection", "Rewrite… to be", and the button "What could I ask?". The design names "Generate Text", "Replace Selection", and "Elaborate Selection"; the rest of the wording is mine.
- Having the custom request use examples of *other* writing tasks, framed as story / request / response. The design states the idea, but the specific framing comes from my recollection of Wordcraft's "related tasks" prompting.
- Layout: editor on the left with a sidebar of controls and suggestion cards on the right. I recall Wordcraft having a similar editor-plus-sidebar layout. I would likely have chosen it anyway.
- Inserting elaborations after the span rather than replacing it.

These did **not** come from Wordcraft: the Claude CLI backend, the JSON output format, the specific example texts, Undo/version history, keeping earlier rounds, and the prompt disclosure.
