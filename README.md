# A Grammar for Human-AI Systems

Sjoerd Vink

A research tool for describing, comparing, and exploring Human-AI systems through a common process grammar.

## Grammar

```
process   :- state transform state {transform state}
state     :- rep {+ rep}
rep       :- id : role medium
id        :- identifier
role      :- instruction | artifact | selection | label | evaluation | …
medium    :- language | visual | spatial | record | tabular | graph | numeric | categorical | formal | audio | multimodal | …
transform :- actor op
actor     :- human | model | tool
op        :- generate | modify | select | specify | translate | expand | extract | decompose
           | compose | match | evaluate | execute | delegate | assign | train | …
```

Curly braces denote zero or more repetitions, and `+` joins representations within a state. In an expression, representations stand in parentheses, transformations in square brackets, and `->` connects states and transformations.

```
(prompt_1: instruction language)
-> [model generate]
-> (drafts_1: artifact language)
-> [human modify]
-> (prompt_1: instruction language)
```

`| …` marks an open vocabulary: the listed terms are seeds, and any new term is accepted. A representation may hold a single item or a collection of items with the same role and medium. Once introduced with its role and medium, it can be referred to by its identifier alone, as in `(prompt_1)`. Letters distinguish actor instances, as in `model_A` and `model_B`. A step that ends in an earlier state, with exactly the same identifiers, goes back to it, which makes a loop: in the example the user rewrites the prompt and the model drafts again.

## Principles

- The raw expression is the source of truth and is stored verbatim.
- The AST is derived by the parser; expressions are validated before saving.
- Structural features are derived from the AST in one place (`domain/grammar/features.ts`).
- Vocabulary is derived from the corpus, never maintained as a closed list.

## Getting started

```bash
npm install
npm run db:seed     # creates data/repository.db and loads six example systems
npm run dev         # http://localhost:3000
```

The database is migrated automatically on first connection. `npm run db:reset` replaces all data with the seed records.

## Scripts

| Script | Purpose |
| --- | --- |
| `npm run dev` / `build` / `start` | Next.js development, production build, production server |
| `npm run lint` / `typecheck` / `test` | ESLint, TypeScript, Vitest |
| `npm run db:generate` | Generate a migration after editing `src/db/schema.ts` |
| `npm run db:seed` / `db:reset` | Seed an empty repository / replace all data with seed records |
| `npm run corpus:export` | Write the local database to `corpus/systems.json` |
| `npm run corpus:import` | Load `corpus/systems.json` into an empty database (`-- --replace` to overwrite) |
| `npm run corpus:embed` | Embed every process description in `corpus/systems.json` and write the map and vectors to `public/embeddings/` |
| `npm run corpus:screenshots` | List systems that have no screenshot yet |
| `npm run build:static` | Build the read-only static site into `out/` |
| `npm run plugin:build` | Bundle the Claude Code plugin CLI and copy the extraction prompt into `plugin/` |

Set `DATABASE_PATH` to use a database file other than `data/repository.db`.

## Compare

`/compare` compares the systems in the corpus, filtered by the facets above it, in five views:

- **Processes** shows each system as a strip of transformations colored by actor.
- **Map** places every process by the meaning of its description (all-MiniLM-L6-v2 embeddings laid out with UMAP), so processes on similar tasks sit close together. A search box embeds a free-text description in the browser and highlights the closest processes.
- **Motifs**, **Flow**, and **Gaps** show recurring sequences of transformations, how representations flow between actors, and the combinations no system uses yet.

## Design

`/design` composes grammar processes for a new system. A design has a name, a goal, and a plain-language description of how the system works; each process has its own description of what happens and when. Steps from the corpus can be searched or suggested from the current state and appended, each representation can be described by what it contains (the grammar records only its kind), similar systems are ranked with the structural similarity measures, and referenced papers are kept with the design. The design lives in the URL (`?d=`), so it works on the static site and can be shared as a link.

## Experiment

`/experiment` runs a within-subject study comparing two ways of specifying a described human-AI system: a free-text prompt for a coding agent, and a grammar canvas where representations and steps are drawn as nodes with natural-language notes. After entering a participant ID, the condition order is drawn at random; part 1 always uses system A and part 2 system B, so each system meets both conditions across participants. The canvas part starts with a short tutorial. Nothing is stored in the browser; leaving the page mid-session asks for confirmation. At the end the participant downloads `<participant>-<part>-text-<task>.md`, the prompt with the session in its frontmatter, and `<participant>-<part>-canvas-<task>.json`, a design spec derived from the canvas (`domain/experiment/canvas.ts`) that `/human-ai:implement` accepts as is, with the session, edit events, and the canvas layout alongside. The system descriptions, their reference grammar expressions, and the tutorial canvas live in `domain/experiment/study.ts`.

## Claude Code plugin

```
/plugin marketplace add sjoerdvink99/human-AI-grammar
/plugin install human-ai@human-ai-grammar
```

| Skill | Use |
| --- | --- |
| `/human-ai:extract <paper>` | extract validated system records from papers with `corpus/prompt.md` |
| `/human-ai:design <goal>` | design a system in conversation and get a Design page link |
| `/human-ai:implement <design>` | implement a design link, `design.json`, or expression in the current codebase |

The skills use `plugin/scripts/human-ai.mjs`, a CLI bundled from `src/plugin/cli.ts` with the website's parser, similarity measures, and corpus snapshot. CI fails when the committed plugin is out of date, so run `npm run plugin:build` after changing `src/domain`, `corpus/systems.json`, or `corpus/prompt.md`. The tests also fail when `public/embeddings/` no longer matches `corpus/systems.json`; run `npm run corpus:embed` after exporting the corpus.

## Corpus

Each record in `corpus/systems.json` holds the paper, the system, and its processes. A process has a `name`, a plain-language `description` of what happens and who or what does it, and the `rawExpression`. New records are extracted with `corpus/prompt.md`.

Screenshots live in `public/screenshots/`, named after the paper's citation key. For multiple screenshots, place them in `public/screenshots/<citationKey>/`; a legacy single image at `public/screenshots/<citationKey>.png` also works (`.webp`, `.jpg`, and `.jpeg` are supported). A system page shows all images in the folder. Keep images around 1600 px wide.

## Publishing to GitHub Pages

The app is read-only: systems are added and changed in `corpus/systems.json`, not through the interface. The published site is a static export of that snapshot.

1. Commit the corpus you want to publish in `corpus/systems.json`.
2. Push to `main`. The workflow in `.github/workflows/pages.yml` runs lint, typecheck, and tests, imports the snapshot, builds with `STATIC_EXPORT=1`, and deploys `out/`.
3. One-time setup: in the repository settings, set **Pages → Source** to **GitHub Actions**.

## Structure

```
src/
  domain/
    grammar/    tokenizer, parser, formatter, features, similarity, vocabulary seeds
    systems/    domain types, corpus entries, filters, facets, dimensions, import schema
    analysis/   k-means grouping and multi-system comparison
    design/     design specs, step search and suggestions, similar systems
    experiment/ study content, canvas-to-grammar derivation, session files
  plugin/       CLI bundled into the Claude Code plugin
  db/           Drizzle schema, client, queries, seed data
  lib/          repository loading, URL query state, formatting
  components/   grammar, systems, design, editor, compare, map, experiment, ui
  app/          routes: /, /systems, /systems/[id], /compare, /vocabulary, /design, /experiment
```

## Extending

- **Dimensions** — add an entry to `domain/systems/dimensions.ts`; it appears in the scatterplot axes, range filters, and grouping.
- **Filters** — add a predicate to `domain/systems/filters.ts` and map it from `SystemQuery`.
- **Similarity** — add or replace measures in `domain/grammar/similarity.ts`; the design page uses them to rank similar systems.
- **Import** — the JSON import format is `systemRecordSchema` in `domain/systems/schema.ts`.
