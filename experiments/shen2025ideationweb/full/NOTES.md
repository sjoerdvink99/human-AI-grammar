# NOTES — decisions the design did not determine

The design (`design.json`) fixes the processes, actors, and representations. Everything below was my choice.

## Stack and libraries

- Vite + React 18 + TypeScript frontend; Express 5 backend run with `tsx`; no graph/UI library (custom SVG canvas
  with `foreignObject` node cards). `concurrently` for `npm run dev`. `node:test` for unit tests.
  Playwright (dev dependency) was used only for a manual UI smoke test.
- Single shared `shared/` folder for types and the path-extraction tool so client and tests use the same code.

## Model provider

- model_1 (LLM): `claude -p --output-format json`, prompt on stdin, `CLAUDECODE` removed from the env,
  run with `cwd` = OS temp dir so the CLI does not read this repo as context. The `result` field of the JSON
  envelope is parsed as JSON (code fences tolerated). One retry with an "invalid output" note when validation fails.
  180 s timeout. All of this is in `server/llm.ts` (`runModel`, `callModel`) — the one place to swap providers.
- model_2 (text embedding model): no embedding endpoint exists in this setup, so `embedTexts` asks the same CLI to
  act as an embedding model by rating each text on 32 fixed, named semantic axes (mechanical, thermal, biological,
  portable, …) from 0–1; the vector is the 32 ratings centred at 0. This is a stand-in for a real embedding model,
  kept behind `embedTexts` so a real one can be dropped in. Fallback/alternative: deterministic hashed
  bag-of-words + character trigram vectors (`EMBED_PROVIDER=local`, also used automatically if the CLI call fails).
  Both ideas are always embedded in the same call so their vectors are comparable.

## Data formats

- Idea: `{id, order, origin: ai|human, kind: initial|standalone|derived, createdAt, x, y, object, function, behavior, structure}`.
- Edge: `{source, target, distance 0–1, distanceKind: target|computed}`; AI analogies store the designer's target
  distance, human analogies store the computed distance (the design gives the computed weight only for process 5).
- final_solution: a list of versions `{version, sourceIdeaId, OFBS fields, notes, savedAt}`; v1 is extracted from the
  chosen idea, each save adds a version. Choosing a different idea later starts a new list (after a confirm).
- Persistence: one session in `data/session.json`; "New task" clears it. Single user, no accounts.

## Model prompts (server/prompts.ts)

- OFBS field definitions given to the model: object = what it is, function = purpose for the user, behavior = how it
  acts/operates, structure = parts, materials, arrangement; 1–2 sentences each; JSON-only replies.
- Initialization prompt asks for exactly four ideas that differ in working principle; validated to exactly four
  ideas with four non-empty string fields.
- New-creation prompt includes the design task and the objects of all existing ideas to avoid duplicates
  (the design's preceding state contains idea_map, so this stays within it).
- Analogy prompt includes the task, the source idea, the numeric distance, and a verbal band:
  <0.2 very near … ≥0.8 very far ("distant domain, shares only the abstract function").

## Analogical distance (tool_2)

- Per-field cosine distance between source and derived idea, weighted object 0.4, structure 0.3, behavior 0.2,
  function 0.1 (analogies keep function and change surface/form, so those differences count most). Clamped 0–1.

## Layout and styling

- Header (task, legend, Overview / Final concept / New task) + full-height canvas + 380 px right panel.
- Start screen with a single task textarea when no design space exists.
- Initial four ideas placed on a circle around the origin; new ideas placed where the designer double-clicked or
  released the analogy gesture, nudged down if they would cover an existing node.
- Colours: AI = blue, human = amber; focused idea and its path in orange, other nodes dimmed while a path is shown;
  chosen final concept marked with a green star/outline. Edge labels "d 0.42"; computed distances dashed with `*`;
  edge thickness grows as distance shrinks.
- Dot-grid background, pan by dragging empty space, zoom with the wheel, nodes draggable (positions saved).

## Interaction details

- Single click on empty canvas = overview; double-click on empty canvas = creation popover (toggle AI creation /
  Human creation). Single click on a node = path view; double-click on a node starts the distance gesture.
- Distance gesture: after the double-click, a dashed line follows the cursor with rings at 0.25/0.5/0.75/1.0;
  360 world-px = distance 1; the next click places the new idea and opens the extend popover
  (toggle AI analogy / Human reasoning). The AI tab shows a slider prefilled with the dragged distance so it can be
  fine-tuned. Esc cancels the gesture.
- Generative steps show a dashed placeholder node with a spinner at the target position; failures show the error
  with Retry / Dismiss. Several generations can run at once. Generated ideas are added directly (the design has
  tool_1 commit them, with no human review step). Results that finish after a reset are discarded.
- After a human analogy, a toast reports the computed distance.
- Final concept panel: editable OFBS + notes, "Save as vN", discard, version buttons to view and reload older
  versions, and a list of all other ideas with "+" buttons that append a field's text to the matching final field
  (my reading of "drawing on useful elements of other explored concepts").
- The idea map stays visible and clickable while refining the final concept.

## Known limits

- The LLM-as-embedding stand-in gives coarse distances that are compressed toward the low end when ideas share
  the task's function (e.g. 0.03 for a paraphrase vs 0.19 for a different mechanism in testing).
- Panning stops if the cursor leaves the canvas.

## Did the design remind me of a specific published system?

Partly. The object–function–behavior–structure format reminded me of Gero's Function–Behaviour–Structure (FBS)
design ontology, and the "analogy at an adjustable distance" idea reminded me of the design-by-analogy literature
on near-field versus far-field analogies. The graph canvas with nodes tracking human and AI ideas felt like the
general family of node-based LLM ideation canvases, but I could not tie the design to one specific published
system with confidence, so I did not model the implementation on any particular system.

Choices that came from that background knowledge rather than from the design:
- The field definitions in the prompts (function = purpose, behavior = how it acts, structure = parts and arrangement)
  follow the usual FBS reading.
- The verbal distance bands in the analogy prompt (near = same domain; far = different domain that keeps the
  function) and the distance weights (low weight on function, high on object/structure) come from the
  near/far analogy idea in design-by-analogy research.
