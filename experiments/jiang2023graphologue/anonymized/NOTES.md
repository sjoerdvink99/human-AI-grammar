# NOTES — decisions the design did not determine

The design (`design.json`) has 19 processes but no name beyond "System X", no goal, no descriptions, no representation
descriptions, no references and no images. Identifiers are opaque (`r1`…`r65`). Everything below except the
process structure (actors, operations, roles, media, collections, versions) is my decision.

## Meaning of the representations

| Decision | Choice |
|---|---|
| What r1/r2 are | r1 = the user's question; r2 = fixed, editable annotation instructions (Settings panel). The design only says two instruction-language inputs are composed by a tool. |
| What r4* is | Response paragraphs with inline annotations. The model generates a *collection* of language artifacts, and tools extract both text and records from it, so I chose an inline markup the tools can parse. |
| Annotation syntax | `[surface ($N1)]` for entities, `[phrase ($R1, $N1, $N2)]` for relations; entity ids are global across the response. |
| r5 / r6 / r7 | r5 = plain text per paragraph (markup removed); r6 = entity mention records `{id,label,paragraph,start,end}`; r7 = relation records `{id,label,source,target,paragraph,start,end}`. Offsets into r5 make text↔diagram matching (processes 8, 9, 13) possible. |
| r8* | One directed node-link diagram per paragraph. |
| r9 / process 2 | Validation per paragraph: leftover markup, relations pointing at undefined entities, and paragraphs without entities are **errors** (they trigger model repair). Self-loops, paragraphs with no relations, and one id used for differently named entities are **warnings** (shown only). |
| When process 2 runs | Automatically once after every model step that changes r4 (processes 1, 5, 6, 7), plus a manual **Validate & repair** button. One repair round per trigger. |
| Process 3 (r12–r17) | "Second opinion": for each paragraph the model independently re-explains the same point in its own annotated paragraph. That paragraph is extracted and drawn like the primary one. Its ids are numbered independently. |
| Process 4 (r18–r20) | "Formalize claims": the model translates each plain paragraph into logic facts `predicate(subject, object).` (r19, `formal`). A deterministic parser turns them back into sentences (r20). Parse errors are reported. |
| Process 11 | Source switch (Primary / Second opinion / Formalized claims). It shows, for each paragraph, the chosen source's text (r45) next to its diagram (r46). Formalized claims have no diagram of their own in the design, so the primary diagram is shown with them. |
| Process 5 | Clicking a node or link opens a menu with three follow-up kinds (r22): explain more, give example, why does it matter. The new paragraph is inserted after the paragraph it came from. The process then loops back to the full r4–r8 state. |
| Process 6 | **Expand** replaces a paragraph with 2–3 more detailed paragraphs. |
| Process 7 | "Add to the answer" kinds (r28): continue, examples, caveats/counterpoints, summary. New paragraphs are appended. |
| Process 10 | Filter choices (r41): all entities / hide isolated entities / only entities shared across paragraphs. |
| Process 12 | Text display modes (r47): plain text with marks (r5) or annotated source (r4). |
| Process 14 / 15 | Delete paragraph; move paragraph to a chosen position (r55 = paragraph, r56 = target position). |
| Process 16 | Merge all paragraph diagrams into one (r58). r57 = merge key: entity id, or same label (case-insensitive). |
| Process 17 | r59 = number of top "hub" concepts (by degree in the merged diagram): 1, 3 or 5. r60 = the paragraph diagrams containing those hubs, with the hubs highlighted. |
| Process 18 | Checkboxes over paragraphs (r61*) and **Merge selected**, which recomputes the merged diagram from that subset (r58_2). |
| Process 19 | An entity list (from r6) with mention counts. Picking one matches nodes in the merged diagram by id or label (r64*), and the diagram is cut down to those nodes plus their neighbours, with the matches highlighted (r65). |
| Versions | Each new r4 version is stored in a History list with revert. Relation ids are renumbered after every compose/modify so they stay unique. Entity ids are kept. |

## Model prompts

All prompts are in `server/prompts.ts`, one per model operation. They share a system prompt that asks for a single JSON
object. Output schemas: `{"paragraphs": string[]}` (generate, expand, more), `{"paragraph": string}` (repair,
second opinion, follow-up), `{"code": string}` (formalize). Validation happens on the server where each output is produced. Every paragraph
must contain at least one parseable entity annotation, and formal code must contain at least one parseable fact. Otherwise the call is
retried once with the error. Follow-up, expand and more prompts include the current entity table and the next free `$N` number,
so ids stay consistent across the response.

The first real run showed the model restarting `$N1` in every paragraph. I fixed this three ways:
- r2 and r3 now tell the model that ids are global across the response.
- Diagrams label nodes by the paragraph's own mentions.
- Tool evaluate warns when one id names different things in different paragraphs.

## Technical choices

| Area | Choice |
|---|---|
| Stack | React 18 + TypeScript + Vite frontend; Express 5 backend run with `tsx`; Vitest for tests. |
| Model provider | `claude -p --output-format json --tools "" --no-session-persistence --system-prompt …`, `CLAUDECODE` removed, prompt on stdin, 240 s timeout, isolated in `callModel()`. Per-paragraph calls (repair, second opinion, formalize) run with concurrency 3. |
| Where tools run | Deterministic tools (extract, evaluate, translate, match, select, modify, compose of graphs) live in `src/shared/` and run in the browser. The server uses the same code for output validation. Prompt composition runs on the server. |
| Graph layout | `dagre`, left-to-right, drawn as SVG by hand so nodes and links can be highlighted and dimmed. |
| Streaming | None. The CLI's JSON output arrives all at once, so the app shows a status bar with a spinner and disables actions while a call runs. |
| Persistence | `localStorage` (question, instructions, paragraphs, history, second opinions, formalizations). No database. |
| Layout | Header with the question field. Three tabs: "Text + diagrams" (one card per paragraph, text on the left, diagram on the right), "Merged diagram" (big diagram + hub strip, sidebar with paragraph checkboxes and entity list), "Compare sources" (three columns: primary text, chosen source, diagram). |
| Styling | Plain CSS, light theme, blue for entities, rust italics for relation phrases, yellow for highlights, unrelated items dimmed when something is selected. |
| Interaction details | Clicking a node, a link, an underlined entity or an italic relation phrase highlights the matching items. Dragging a text selection highlights what overlaps it. Clicking empty card space clears the highlight. Prompts sent to the model can be inspected in Settings and in Compare ("show prompts"). |
| Staleness | Second opinions and formalizations are keyed by paragraph and marked "stale" when the paragraph changes. Re-running only processes stale or missing paragraphs. |

## Verification

- `npm run typecheck`, `npm run build` and `npm test` (15 unit tests covering extract, evaluate, translate, merge, filter, hubs, match, compose, formal translation, and JSON reply parsing) all pass.
- `scripts/smoke.ts` was run against the live server. Every model endpoint (generate, repair, second opinion, formalize, follow-up, expand, more) returned valid output through the `claude` CLI in 4–11 s.
- The production server serves the built app and returns proper API errors.
- **Not done:** I had no browser tool, so I did not click through the UI. UI-only processes (8–19) are covered by the unit tests of their tool functions and by type-checking, but not by an interactive walkthrough.

## Did the design remind me of a published system?

Yes. Process 1 (compose a prompt → model generates text → extract entities and relations → build a graph per chunk) and process 2
(evaluate the annotations → compose repair prompts → model fixes them → re-extract) strongly reminded me of **Graphologue**
(Jiang et al., UIST 2023). It turns LLM responses into interactive node-link diagrams by having the model annotate entities and relations inline.

Choices that came from that knowledge rather than from the design:
- **The inline `[text ($N1)]` / `[phrase ($R1, $N1, $N2)]` annotation syntax** and reading r4 as annotated text. Graphologue uses a very similar format. The design only says "language artifacts from which a tool extracts language + two kinds of records".
- **One diagram per paragraph**, shown next to its text, and **merging them into one diagram** (processes 16 and 18). I interpreted r8* and r58 this way because Graphologue builds diagrams chunk by chunk and lets users merge them.
- **Process 2 as validation and repair of annotations.**
- **Linking text and diagram by highlighting** (processes 8, 9, 13), and **follow-up questions launched from a node or link** (process 5).
- The general look: text on one side, the diagram beside it, entities and relations coloured differently.

Choices that are mine and not from Graphologue as I remember it: the "second opinion" reading of process 3, the logic-facts
formalization of process 4, the source comparison in process 11, the entity filters (10), hub-based paragraph selection (17),
entity focus in the merged view (19), paragraph expand, delete and move (6, 14, 15), the "add to the answer" kinds (7), and all specific
prompts, schemas and styling. I did not look up the paper or any implementation. Where my memory of Graphologue could
have filled in details, I followed the design's structure instead.
