# NOTES — decisions the design did not determine

The design gave only the 22 expressions. It had no goal, no system or process descriptions, no
representation descriptions, no references and no images. Every identifier is an opaque `rN`. So
everything below except the *shape* of each process (which actors, which operations, which
media/roles, which representations appear together, and the connections between processes) is my
choice.

## What the representations mean

| Decision | Choice |
| --- | --- |
| Overall purpose | A branching "think on a canvas with an LLM" tool: questions, answers and generated ideas are nodes in a graph (`r1`); canvases are organized in a hierarchy (`r33`). |
| r1 (artifact graph) | One canvas: text nodes (question, note, answer, concept, subtopic, question, topic) and edges. |
| r2 | Text typed in a bottom composer; added as a "question" (or "note") node. |
| r3/r6/r9/r12 (selection categorical) | Selecting one node on the canvas; the chosen toolbar button says which process runs. |
| r4 | The selected node's text, used as-is as the prompt (with the texts of up to 4 ancestor nodes as context). |
| r5 | The model's answer node. Only answers from P2 ("Ask") get the P7 summaries, because P7 starts only from r5. |
| r7/r8 | "Elaborate": go one level deeper on a node. |
| r10/r11* | "Subtopics": 3–6 noun phrases, each a new node. |
| r13/r14* | "Questions": 3–5 follow-up questions, each a new node. |
| P3 vs P4/P5 model | `model_1` and `model_2` are separate configurations: `model_1` = Claude Sonnet writing prose; `model_2` = Claude Haiku writing structured JSON. |
| r15/r16 + loop (P6) | A follow-up chat inside an answer node. The design ends in the same state (r1_3 + r5_1), so rounds are stored in a separate `threads[nodeId]` list and do not change the graph or the answer. All earlier rounds stay visible; the user can keep asking. |
| r17*/r18*/r19/r20* (P7) | Three prompts composed from the answer → keywords (r18*), a one-sentence summary (r19), key points (r20*). Runs automatically right after an answer arrives (tool-triggered, no human step). |
| r21 (instruction numeric) | A 0–3 "Detail" slider per canvas (Keywords, Key points, Summary, Full text). Default 3 (full). |
| r22 | The level picked by rounding the slider value. |
| r23 | The text a node shows at the chosen level. |
| r24 (P9) | K/P/S/F buttons on each answer node that pin a level for that node; clicking the pinned one again unpins it. |
| r25 (selection spatial) | A text range highlighted with the mouse inside an answer. I allowed it on every answer-type node (answers, elaborations, concept explanations), not only on P2 answers. |
| r26 | A "concept" node holding the highlighted text, linked to its source and placed to the right. |
| r27/r28/r29 (P11) | Three fixed concept actions: Explain, Example, Why it matters; `model_1` answers. |
| r30 (artifact spatial) | Node positions, stored separately from graph content (`Canvas.positions`), changed by dragging. |
| P13 | Edit text (double-click), delete (Backspace/Delete), connect nodes (drag between handles), delete edges. |
| r31*/r32 (P14) | All node texts → a 2–6 word canvas title from `model_2`, assigned to the canvas. Runs from a header button that is enabled once the canvas has an answer (P14 starts from r1_3). |
| r33 | The hierarchy of canvases, shown as an indented outline in the left sidebar. |
| P15 | "Dive in" on a node: makes a child canvas titled with the node's text (r36), links the node to it (r1_11), adds it to the hierarchy (r33_2), then fills it with `model_2` subtopics (r38*). The new child opens side by side with its parent. |
| P16 | Select a canvas in the sidebar, type a name → new child canvas. |
| P17 | Select a canvas → `model_2` suggests a broader topic → a new canvas inserted *between* the selected canvas and its parent. |
| P18 / P19 / P20 | These three are structurally identical ("type text → new canvas"), but P20 continues only from P19. I chose: P18 = new root canvas; P19 = new top level that becomes the parent of all current roots; P20 = an "Add under ‹that level›" field that appears after P19. |
| P21 | Side by side view of a parent canvas (r1_11) and its child (r36). Shift-drag box selection on the left (r52) → copy the induced subgraph (r53) → click on the right to choose where it goes (r54) → copies are placed keeping their relative layout (r36_3). I copied nodes rather than moving them, because r1 keeps its version in the design. |
| P22 | Delete the selected canvas and its whole subtree (with a confirm prompt). The last canvas cannot be deleted. Nodes that linked to deleted canvases lose the link. |

## Generative-step handling (`~`)

- Each generative step first inserts a **placeholder node** with a spinner, connected by an animated edge. List outputs replace the placeholder with one node per item.
- Failures turn the placeholder into an error with a **Retry** button. P7 failures show "retry levels". P14/P17 show inline errors.
- Pending steps cannot survive a page reload; on reload they are marked "Interrupted by reload" so they can be retried.
- Validation happens on the server. Structured outputs use `--json-schema` (list min/max sizes), and list items are trimmed, deduplicated and capped in length. Empty texts or titles are rejected. Questions are forced to end with "?".
- No human review gate before results are added: no human step follows these model steps in the design, so outputs go straight onto the canvas, where they can be edited or deleted (P13).

## Technical choices

| Area | Choice |
| --- | --- |
| Stack | Vite 5 + React 18 + TypeScript; Express 5 server run with `tsx`. |
| Graph view | `@xyflow/react` (v13). Its new Changeset API is handled in `CanvasView.tsx`. |
| State | `zustand` with `persist` to `localStorage` (canvases, hierarchy, threads). No database and no accounts. |
| Model provider | `callModel()` in `server/model.ts` spawns `claude -p <prompt> --output-format json --model <sonnet|haiku> --system-prompt … --tools "" --no-session-persistence [--json-schema …]` with `CLAUDECODE` removed from the environment. It reads `structured_output` or `result`. Models can be overridden with `MODEL_1` / `MODEL_2`. Timeout is 180 s. |
| API | One `POST /api/<op>` endpoint per model operation (answer, elaborate, subtopics, questions, followup, zoom-levels, concept, canvas-title, broader-topic). |
| Prompts | Written in `server/operations.ts`. `model_1` system prompt: plain prose, no markdown, under 220 words. `model_2` system prompt: short, specific, non-overlapping JSON items. |
| Layout | A 260 px left sidebar (hierarchy plus canvas-management forms). The header has the title, Suggest title, the Detail slider and a Side-by-side picker. The canvas fills the middle, and a composer sits at the bottom. |
| Node placement | Automatic. Children go in a row under their parent, pushed down past any overlapping node (estimated heights). A placeholder that grows when its text arrives is moved again. Concepts go to the right of their source. |
| Styling | Light theme with one colour per node kind (question yellow, answer white, concept green, subtopic blue, question pink, topic orange, note grey), small uppercase kind badges, and keywords in bold blue. |
| Interaction details | The node toolbar appears only when exactly one node is selected. A question node also shows an inline "Ask ▸" button. Enter submits the composer and Shift+Enter adds a newline. Double-clicking the background drops a note. "↖ parent" in the header goes up a level. Clicking a sidebar row selects it, and double-click or "open" opens it. |
| Tests | Vitest unit tests for the tool functions (`src/tools.test.ts`). The Playwright walkthrough (`scripts/walkthrough.cjs`) drove all 22 processes against the running app with real model calls, and all passed. |

## Verification

- `npm run typecheck`, `npm run build` and `npm test` (6 tests) all pass.
- All 9 model endpoints were called through the real Claude Code CLI and returned valid output.
- The browser walkthrough reached every transformation of P1–P22 in the running app: P1, P2, P7, P8, P9, P10, P11, P6, P3/P4/P5, P14, P15, P21, P12, P13, P16, P17, P18, P19, P20, P22, and the state survived a reload.

## Did the design remind me of a published system?

Yes. Overall it reminded me of **Sensecape** (Suh et al., UIST 2023): an LLM sensemaking tool with
a canvas view and a hierarchy view, semantic zoom, and multilevel abstraction. The node-level
branching with LLM-generated subtopics and questions also resembles **Graphologue** by the same
group, though less closely. I did not look either system up; this comes from memory.

Choices that came from that memory rather than from the design:

- Reading the whole app as "canvas + hierarchy of canvases" (r1 vs r33), with P15 as creating a sub-canvas from a node and P21 as moving content between levels.
- Reading P7–P9 as **semantic zoom / levels of abstraction**: keywords, summary and key points chosen by a numeric control (r21). The specific levels (keywords, key points, summary, full text) come from my memory of Sensecape's zoom levels. Sensecape ties the level to canvas zoom; I used an explicit slider instead.
- Naming the P4/P5 list generators "Subtopics" and "Questions", and the P10 highlight-to-extract "concept" interaction.
- P14 as automatically naming a canvas/topic from its contents, and P17 as asking the model for a broader (parent) topic in the hierarchy.
- Using a different, lighter model for the structured steps (`model_2`) was my own choice. The design only says the two model roles differ.

Choices that are my own and not from that system, as far as I know: the follow-up thread inside an
answer node (P6), the meanings of P18/P19/P20 (new root / wrap all roots / add under new level),
copying (not moving) nodes in P21 via a side-by-side view, and all styling and layout details.
