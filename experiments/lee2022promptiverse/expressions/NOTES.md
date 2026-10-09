# NOTES — decisions the design did not determine

The design contains only five process expressions. Goal, description, process descriptions,
representation descriptions, references and images are all empty, so everything below is my choice.

## Purpose and semantics (inferred)

- **What the system is for:** building a concept knowledge graph from a transcript and turning it into
  question prompts for learners. I read "prompt dyads" and "scaffolding prompts" as *questions put to a
  learner*, not as prompts to a language model.
- **transcript:** free text the user pastes or loads (a sample photosynthesis lecture is included). No
  audio/video ingestion.
- **candidate_entities:** `{id, name, description, quote}`; ids are slugs of names; quotes are dropped
  if they do not occur verbatim in the transcript.
- **candidate_relations:** directed edges `{source, target, label, evidence}` between candidate
  entities; edges that reference unknown entities or self-loops are dropped in validation.
- **initial knowledge_graph:** the selected entities as nodes only, no edges. Relations enter the graph
  only through process 3 (human-confirmed). I chose this because process 3 exists to add relations and
  uses candidate_relations as evidence; copying them into the graph at composition would make it mostly
  redundant.
- **knowledge_graph:** nodes `{id, name, description, note}`, edges `{id, source, target, relationClass,
  prompt, note}`. The edge keeps its prompt_preview, and process 5 reuses that (edited) prompt.
- **relation classes** (fixed set, enforced in code in `server/model2.ts` and typed in `src/types.ts`):
  is-a, part-of, causes, enables, requires, example-of, contrasts-with, used-for, property-of,
  related-to. Edges read "SOURCE class TARGET".
- **annotation (process 4):** a selected node or edge; "modify" covers rename, edit description, edit
  prompt, change class, add a free-text note, reverse direction, and delete.

## Tools (deterministic algorithms)

- **tool_1 match (process 2):** only uses candidate_entities and knowledge_graph (the state the design
  provides). It ranks candidates not yet in the graph by token overlap between their name/description
  and graph nodes (name tokens weigh double) plus a small prior for extraction order.
- **tool_1 match (process 3):** ranks unlinked graph nodes by extracted candidate relations with the
  source (+3 each) and the number of transcript sentences that mention both names. Shows the evidence.
- **tool_2 generate (process 3 + 5):** one question template per relation class (e.g. causes →
  "How does {S} lead to {T}?").
- **tool_2 select:** maximal simple directed paths (DFS) from nodes with no incoming edges, plus
  starting points that can only be reached through cycles; limits of 5 edges per path and 60 paths.
- **single prompts:** one per edge that appears on any path; the edge's stored prompt wins over the template.
- **dyads:** prompts of two consecutive edges on a path, text "A. Building on that: B."
- **scaffolding prompts:** for each path with ≥2 edges, the chained dyads as numbered steps plus a
  closing synthesis question ("how does FIRST ultimately connect to LAST?"). Single-edge paths make no
  dyad and no scaffolding prompt.

## Model steps

- Provider: local Claude Code CLI via `callModel()` (`server/model.ts`), `claude -p --output-format
  json --append-system-prompt <role>`, prompt on stdin, `CLAUDECODE` removed, 180 s timeout. Default CLI model.
- JSON is pulled from the reply (fences tolerated), validated with zod, and retried once with the
  validation error appended.
- **model_1 extract prompt:** asks for 8–40 entities ordered by importance, with a one-line definition and
  a verbatim quote, and for relations whose endpoints must be listed entity names.
- **model_2 assign prompt:** transcript (cut at 30k chars), the two entities with descriptions, the candidate
  relations between them, existing graph relations that touch either, the allowed classes; returns 1–3
  `{relationClass, confidence, rationale}`. Out-of-set classes are filtered in code.
- `~` handling: no `~` appears in the design, so there is no regeneration UI. Loading states, error
  messages and retry are shown. model_2 runs automatically when the pair is chosen. The user can also
  override with any class, so the recommendation is never applied without a human choice.

## Interaction and layout

- Single page, three columns: transcript (left), node-link graph (centre, SVG + d3-force,
  draggable nodes), mode panel (right). Five mode tabs, one per process: 1 Extract, 2 Entities,
  3 Relations, 4 Edit, 5 Prompts. Tabs 2–5 are enabled once the graph has nodes.
- Transcript is editable in mode 1. In modes 3/4 it shows only the sentences that mention the selected
  entities, with the names highlighted (this keeps transcript + selection in one view as the state requires).
- Process 3: click a node to set the source; pick the target from the ranked list (or click a second
  node). Recommendations appear with confidence bars and rationales, then the full class grid, then
  the prompt preview and "Add relation". After adding, the source stays selected so the loop can repeat.
- Process 2 loop: suggestions recompute after every addition; the newly added node is highlighted.
- Process 5: "Generate prompts" runs all four tool steps at once; results in sub-tabs (Scaffolding /
  Dyads / Single / Paths); hovering a card highlights its path in the graph; JSON export and copy.
- Rebuilding the graph from process 1 asks for confirmation because it replaces the graph.
- Styling: neutral grey/white, blue for actions and model output, orange for the selected source.

## Data, persistence, libraries

- Workspace (transcript, candidates, graph) is saved in `localStorage`, with JSON export/import and "New".
  Prompt outputs are not persisted; they can be exported.
- Libraries: React 19 + Vite + TypeScript, Express, zod, d3-force, tsx, vitest, concurrently.
- Tests: vitest on tool_1/tool_2 and JSON extraction. Both model endpoints were exercised against the
  real CLI (extraction ~25 s on the sample; class recommendation returned part-of 0.9 for
  chlorophyll→chloroplast). I did not click through the UI in a browser. The build, typecheck and
  dev-server proxy were checked.

## Did the design remind me of a published system?

Somewhat, but not of one system I can name with confidence. The pattern (transcript → LLM-extracted
concepts → teacher-curated concept graph → relation-typed edges → question prompts along graph paths →
"scaffolding") resembles the family of HCI/learning-sciences tools for building concept maps or
knowledge graphs from lecture videos and generating scaffolded questions for video-based learning (for
example research prototypes from CHI/L@S that generate questions from video knowledge graphs). I do
not remember a specific paper well enough to copy its details, and I did not look one up.

Choices that came from that general background rather than from the design:
- reading "prompts" as learner-facing questions and calling the input a lecture-style transcript
  (the sample is a lecture);
- the educational framing of the relation classes (prerequisite-like `requires`, `example-of`,
  `contrasts-with`) and question templates per class;
- the "synthesis" closing question at the end of each scaffolding sequence.

All other choices (algorithms, layout, prompts, schemas) were made from the expressions alone.
