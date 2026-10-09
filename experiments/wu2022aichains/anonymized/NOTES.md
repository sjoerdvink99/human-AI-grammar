# NOTES — decisions the design did not determine

The design gives only nine expressions with opaque identifiers (r1…r27). It has no name beyond
“System X”, no goal, no description, no process descriptions, no representation descriptions,
no references and no images. So everything below the level of "which steps exist, in what
order, with which roles and media" was my own choice.

## What the application is

- **Domain.** I read it as a **writing studio**. Most representations are `artifact language`,
  there is one graph artifact that sits next to a text artifact, and there is a code-plus-requirements flow.
- **Grouping.** Processes became five tabs. P1–P4 share `r1` and are one workspace ("Map → Article").
  P8–P9 share `r21` and are one workspace ("Editor"). P5, P6 and P7 have no connections, so each
  got its own tab ("Outline & Translate", "Brainstorm", "Code Check").
- **What each identifier means** (full table in PLAN.md):
  - r1 is a concept map and r2 is a source document.
  - r3 holds key points, r4 one passage per key point, and r5 the composed article.
  - r6 is a rewriting brief, r7 the alternative passages, and r8 the alternative article.
  - r9 is a topic, r10 section headings, r11 section bodies, and r12 their translations.
  - r13 is a problem, r14 ideas, and r15 developed pitches.
  - r16 is code, r17 requirements, r18 a plain-language explanation, r19 unmet requirements written as fix instructions, and r20 a review.
  - r21 is the user's text. r22 is the rhetorical move of its last paragraph, r23 candidate continuations, and r24 the chosen continuation.
  - r25 is the text's genre, r26 candidate titles, and r27 the chosen title.
- **Label sets** (`categorical`). The design gives no values, so I chose them:
  - Moves: introduction, background, argument, evidence, counterpoint, transition, conclusion.
  - Genres: academic, journalistic, narrative, technical, persuasive, personal.
  - The server checks model output against these sets and rejects anything outside them.
- **Translate (P5).** I read it as translation into another natural language. The target language
  is an interface setting (default Spanish, eight options). The design has no representation for it.
- **Translate (P7).** I read `code → language` as "explain the code in plain language".
- **P8 "human modify" back to r21.** The user edits the chosen continuation, then appends it to the
  end of the text. After that the label and candidates are cleared, so the next round starts fresh.
  Earlier rounds stay in a history list.
- **P9 output.** The selected title r27 is shown above the text. It is not inserted into r21.
- **P4 versioning.** Each content edit to r1 (add, rename or delete a concept, add or delete a relation) bumps
  the r1 version and is logged. Dragging nodes is treated as layout only and does not bump the version.
  If r1 changes after extraction, the app shows a "stale" warning instead of rerunning P1 automatically.
  The design gives no trigger, so I left it manual.
- **P2 trigger.** "Recompose" is enabled once any passage has been edited. Each recomposition is kept
  as r5_1, r5_2, … with version buttons so the user can compare them.
- **P3 compose.** The prompt sees only r1 + r3 + r7, not the brief r6, because r6 is not in the
  preceding state. r8 is shown side by side with the current r5.
- **P7 output.** r16_2 replaces the code in the editor. All versions are kept with a line diff
  (LCS) and simple regex syntax highlighting. There is no accept/reject step, because the design has none.
- **Triggers.** One button per process runs its model steps in sequence. Each step shows a
  pending/running/done/error status pill. When a step fails, the chain stops and the error is shown.
- **Example content.** Every tab starts with example content: a photosynthesis map and document,
  a balcony-garden topic, a library brainstorm, a buggy `average()` function, and a remote-work text.

## Technical choices

- **Stack.** Node 20 + Express (the only dependency), a static vanilla-JS frontend with no build step,
  and `node --test`. There is no TypeScript, so the "type check" is `node --check`.
- **Persistence.** The whole client state is kept in browser localStorage and can be cleared with Reset.
  The server is stateless.
- **Model provider.** `callModel()` in `server/llm.js` runs:
  - `claude -p --output-format json --append-system-prompt <role>`
  - with the prompt on stdin, `CLAUDECODE` removed from the environment, and the OS temp dir as cwd so no project context leaks in.
  - It reads `result` from the JSON envelope.
  - Set `LLM_PROVIDER=mock` for tests.
- **Output format.** Every prompt asks for a single JSON object (`{"items": [...]}`, `{"text": ...}`,
  `{"label": ...}` or `{"code": ...}`).
  - The parser tolerates code fences and extra prose.
  - Validation checks item counts (one output per input where steps map one-to-one), non-empty text, and labels in the fixed set.
  - An invalid output is retried once.
- **Prompts.** One prompt per operation, in `server/steps.js`. Each prompt is built only from the
  representations in the preceding state, for example "developIdeas" does not see r13. The graph is serialized as concept and relation lines.
  "explainCode" is told to describe only what the code does. "extractUnmet" may return an empty list.
- **Graph view.** A hand-written SVG node-link view:
  - drag to move a concept; click to select; shift-click a second concept to relate them
  - click a relation label to delete it
  - add, rename and delete concepts through form fields.
- **Styling.** A neutral light theme with system fonts and serif article text. Each panel title has a
  small monospace chip naming the design identifier (for example `r4_2*`) so you can trace it back to the design.

## Verification

- `npm test` passes 6/6 with the mock provider.
- Every model step was called against the real Claude CLI over HTTP and returned valid output.
- A Playwright run drove the real UI through all nine processes: P1 → P2 edit + recompose → P3,
  P4 graph edit, P5, P6, P7 (revised code + diff), P8 select/edit/insert loop, and P9 title selection.
  There were no page errors.
- I could not view the screenshots (file-read permission was denied), so the visual layout was not
  checked by eye.

## Did the design remind me of a published system?

Not strongly. The design is anonymized and its nine processes look like several different tools.

- **P1–P4** (a graph artifact next to text, extract → generate → compose, human edits to the graph
  or passages, then recompose) loosely reminded me of graph-based writing assistants. The closest
  is **VISAR** (Zhang et al., 2023), which uses a hierarchical argument graph to plan and draft
  persuasive writing. It also resembled concept-map-to-text tools in general.
- **P8/P9** (classify the text, then suggest continuations or titles, and the user picks one)
  reminded me of rhetorical-structure-aware writing assistants in general, not any one paper.
- **P7** looks like generic "explain code, check it against requirements, critique, revise"
  pipelines from LLM self-repair work.

Choices that may come from this background knowledge rather than from the design:
- Calling r1 a "concept map" whose nodes guide extraction and ordering, and calling r5 an "article".
  This was nudged by graph-to-writing systems like VISAR. The design only says "artifact graph".
- Labeling r22 as a *rhetorical move* (introduction, argument, evidence, counterpoint, …). This
  comes from familiarity with rhetorical-move writing tools.
- Making r19 "requirements not met, written as fix instructions". This follows the
  self-repair / code-critique pattern.

Everything else (tabs, example content, label values, prompts, the stack) was my own default,
not taken from any specific system.
