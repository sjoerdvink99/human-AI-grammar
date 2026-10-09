# NOTES — decisions the design did not determine

The design contains only six typed expressions. The goal, descriptions, representation
descriptions, references and images are all empty, and every identifier is opaque (`r1`…`r30`).
So almost every decision about meaning was mine. The design fixed: the steps, their actors and
operations, the role and medium of each representation, which steps are generative (only the two
`[model generate]~`), what are collections, and how the processes connect.

## Interpretation (the biggest decisions)

| Design element | What the design fixed | What I chose |
|---|---|---|
| Overall purpose | a formal artifact varied by a model into a collection, then analysed with tools | Explore many model-written variants of one program |
| Domain of `formal` | code or a query | Single **JavaScript functions** (entry = first top-level function), runnable in Node |
| r1 | artifact formal | Seed program; default seed is a `slugify(title)` function |
| r2 | instruction record | `{instruction, count (1–20), examples}`; examples are the argument lists used later by both execute steps (the design does not say where execution inputs come from) |
| r3_1 → r3_2 `[tool modify]` | a deterministic modification | Normalization: strip code fences/trailing spaces, drop duplicates and seed copies, check parse and entry name, assign ids `r<round>.<n>`. Invalid variants are kept but flagged and left out of later analyses |
| r4 `[tool extract]` | tabular | Static features: non-empty LOC, statement count, cyclomatic complexity, token count, loops (incl. map/filter/reduce/forEach), regex use, called function names |
| r5 `[tool match]` | tabular | Pairwise Jaccard similarity of token trigrams (`{a,b,sim}` rows) plus similarity to the seed |
| r6 `[tool translate]` | spatial | Classical MDS of distance = 1 − similarity (power iteration, deterministic start) |
| r7 | instruction record | Scatter encoding: colour-by, size-by, show labels |
| r8 / r9 | visual / selection categorical* | SVG scatter; click, shift-click, drag-brush; feature-table rows also select |
| r10 | visual | Cards per picked variant showing code with lines not in the seed highlighted green |
| r11 | selection categorical* | Run checkboxes on the compare cards (default: all picked) |
| r12 `[tool execute]` | formal* | Programs run in `node:vm` (fresh context per input, 1 s timeout); each run keeps its code with results so it stays a formal artifact that can be reseeded (P6) |
| r13 | instruction record | Grouping rule: k-medoids on similarity (k), connected components above a similarity threshold, or by a code feature (regex use, loop count, called functions) |
| r14 / r15 / r16 | label* / visual / selection* | Group label per variant; group cards with colour swatch, size bar, member chips, code of the first member; click cards to pick |
| r17 / r18 | tabular / visual | Mean feature values per picked group; grouped horizontal bar chart per feature |
| r19 `[tool compose]` | formal* from r3_2* | **One-point crossover**: the first half of one variant's function body plus the second half of another's (ordered pairs, capped at 30 by default, configurable). Only children that parse and are new are kept. Originals are included |
| r20 / r21 / r22 | tabular / tabular / graph | Top-level statements of each body; statements merged by whitespace-normalized text; graph of statement succession with start/end nodes, edge weight = number of programs |
| r23 / r24 / r25 | spatial / record / visual | Columns by mean statement position, rows by frequency; filters for minimum edge weight and minimum programs per statement, and a label toggle; SVG node-link view |
| r26 / r27 / r28 / r29 | selection* / visual / selection* / formal* | Click statements; show programs containing **all** picked statements with those lines highlighted yellow; checkboxes; run as in P2 |
| r30 → r3_3 | record → modify | Find/replace (literal or regex), on all or checked variants, with a live diff preview. Each apply appends a new version of the collection; earlier versions can be restored |
| P6 r12 → r1_2 → r2_2 → r3_4 | select, specify, generate | "Use as seed" on a P2 run sets the seed and switches to the Generate form, prefilled with the previous request. Because the design has no `[tool modify]` in P6, its output becomes the new collection **without normalization**; only the validation that the model output parses (part of handling `~`) is applied. Runs from P4 (r29) do not offer "Use as seed", because P6 starts from r12 only |
| Shared state | P2–P5 start from r3_2 | All analysis tabs work on the *latest version* of the collection: a new round, an edit or a restore |

## Model step

- One provider function: `callModel(prompt)` in `server/model.ts`. It spawns
  `claude -p --output-format json --tools ""` with `CLAUDECODE` removed from the env, writes the
  prompt to stdin, reads `result` and has a 240 s timeout. `MODEL` / `CLAUDE_BIN` env overrides.
- Prompt (`buildGeneratePrompt`) is built only from r1 and r2. It contains the seed, the
  instruction and the example calls. It asks for exactly N distinct, self-contained variants
  that define the same entry function with the same parameters (no imports, I/O or top-level
  calls), and for a reply of only `{"variants": [...]}`.
- Output validation: extract the JSON object (fences and prose tolerated), require a `variants`
  array, keep strings that parse as JavaScript, and report the dropped count. The count is
  clamped to 1–20.
- `~` handling: loading state with an elapsed-seconds counter, an error message with retry, and
  "Generate new round" for regeneration. Earlier rounds stay in the version history.

## Stack, layout, styling, data

- Vite + React 19 + TypeScript frontend; Express 4 server run with `tsx`; `acorn` /
  `acorn-walk` for parsing; Vitest (+ jsdom, Testing Library) for tests. No chart library: the
  charts are hand-written SVG.
- Pure tool code lives in `shared/` and runs in the browser, except execution, which runs on the
  server because it needs `vm` timeouts. Note that `vm` is not a security sandbox; this is meant
  for local use.
- Layout: a header with counts and reset, then six tabs, one per process (numbered as in the
  design). Two-column panels with input on the left and results on the right, and a card grid for
  collections. Small purple `rN` badges show which design representation each element is.
- Styling: light neutral theme, system font, monospace code with a regex-based highlighter. In the
  runs table, cells that differ from the most common output for an input are yellow, and errors
  are red.
- Persistence: the whole app state is kept in `localStorage`. Per-tab working state (selections,
  specs, composed set) is component-local and is reset when you switch tabs.
- Ids: `r<round>.<n>` for variants and `x<n>(<a>|<b>)` for crossover children. Groups are named
  `C1…` (k-medoids), `G1…` (threshold), or by feature value.

## Verification

- `npm run build` (tsc + vite) passes. `npm test` passes 8 tests: unit tests of every tool
  step, the prompt builder and the JSON extraction, plus a jsdom walkthrough that reaches every
  transformation of P1–P6 with the model call mocked.
- I called the real model endpoint once through `POST /api/generate`. It returned 4 valid
  variants in about 7 s. `POST /api/execute` was checked with curl.
- Not checked in a real browser: brush selection on the scatter uses `getBoundingClientRect`,
  which jsdom does not lay out, so the walkthrough selects through the feature table instead.

## Did the design remind me of a published system?

Not of one specific system with confidence. The opaque design matched a family I know: tools for
making sense of **many model outputs or many program solutions at once**. The closest are:

- **OverCode** (Glassman et al., 2015): it clusters thousands of student solutions by
  canonicalizing them and shows shared lines across solutions.
- Work on **sensemaking of LLM outputs at scale** (e.g. Gero et al., CHI 2024): it aligns and
  highlights what many generated responses have in common or not.
- More loosely, tools that **project generated variants to a 2D map and let users pick, run and
  reseed** (design-space exploration tools such as Spellburst-style creative coding tools).

Choices that came from this background knowledge rather than from the design:

1. Reading the formal artifact as code and the collection as *program variants* of one seed.
   The design only says "formal".
2. Normalizing and deduplicating as the P1 `[tool modify]` (OverCode-style canonicalization).
3. Merging statements across programs by normalized text and drawing a graph of shared
   statements (P4 r21/r22). This is inspired by OverCode's shared lines and by alignment views
   in LLM-output sensemaking tools.
4. Similarity-based clustering for P3 and a 2D similarity map for P2.
5. Running variants on shared example inputs and flagging divergent outputs. This comes from
   differential-testing practice, not from any specific paper.
6. Letting a chosen result become the next seed (P6) as an "evolve" loop. The design does define
   this step; the generational framing is mine.

The one-point crossover reading of `[tool compose]` is my own interpretation. I do not recall it
from a specific system.
