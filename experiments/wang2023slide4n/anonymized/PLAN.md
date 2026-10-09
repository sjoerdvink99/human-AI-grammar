# PLAN — System X

The design has no goal, descriptions, representation descriptions, references, or images.
Only the typed expressions are given. The structure (a multimodal artifact whose parts are
extracted, matched into a graph and partly selected; code/text/record pieces extracted from
the selection; three model roles generating text; snippets of *formal* content explained by
a model; per-item categorical labels; a composed graph translated into an editable *visual*
artifact; a gallery of *spatial* layouts; and a sync step when the source artifact changes)
is read as:

> **A computational notebook (.ipynb) → presentation slides tool.**
> r1 is the notebook (code + markdown + rich outputs = multimodal). The deck (r19) is the
> visual artifact the user edits, and it stays in sync with later notebook edits.

This interpretation is my own inference (see NOTES.md). Defaults taken without waiting for
confirmation, as instructed.

## Stack (repository was empty)

- Node 20 + Express backend (`server.js`), serving a no-build vanilla-JS frontend (`public/`).
- Deterministic tool steps are pure ES modules in `public/lib/tools.js`, imported by both the
  browser and the server, tested with `node --test`.
- Every model step goes through one function `callModel()` in `src/model.js`, which spawns
  `claude -p --output-format json` with `CLAUDECODE` removed from the environment.
- No database: state lives in the browser (with localStorage persistence).

## Representations

| id | type | contents | file |
| --- | --- | --- | --- |
| r1 notebook | artifact multimodal | parsed .ipynb (cells, sources, outputs) | `public/app.js` `state.notebook` |
| r2 cells* | artifact record | `{id,index,type,source,outputs,defines,uses}` per cell | `tools.js extractCells` |
| r3 depGraph | artifact graph | nodes = cells, edges = variable def→use and markdown→code "describes" | `tools.js matchDependencies` |
| r4 graphView | artifact visual | SVG node-link view of r3 | `public/graphView.js` |
| r5 cellSelection | selection record | `{cellIds:[...]}` | `state.selection` |
| r6 deckSpec | instruction record | `{audience, purpose, slideCount, detail, tone}` | spec form, `tools.js validateSpec` |
| r7 codeCells* | artifact formal | `{cellId, source}` for selected code cells | `tools.js extractSelected` |
| r8 markdownCells* | artifact language | selected markdown text | `tools.js extractSelected` |
| r9 outputs* | artifact record | `{cellId, kind, mime, data}` for outputs of selected cells | `tools.js extractSelected` |
| r10 cellContexts* | artifact language | per code cell, matched explanatory markdown | `tools.js matchContexts` |
| r11 notebookContext | artifact language | title/headings/selected prose digest | `tools.js extractNotebookContext` |
| r12 storyline | artifact language | model_1 outline (sections → cells) | `src/process2.js` |
| r13 narrative | artifact language | model_2 per-section slide text | `src/process2.js` |
| r14 slideTexts* | artifact language | per slide heading/bullets/notes | `tools.js composeSlideTexts` |
| r15 snippets* | artifact formal | per slide trimmed code | `tools.js composeSnippets` |
| r16 explanations* | artifact language | model_3 explanation per snippet | `src/process2.js` |
| r17 layoutLabels* | label categorical | one of title/bullets/code/figure/code-figure per slide | `tools.js assignLayouts` |
| r18 deckGraph | artifact graph | deck → slides → elements tree | `tools.js composeDeckGraph` |
| r19 deck | artifact visual | positioned slide elements, rendered as slides | `tools.js translateDeck`, `public/deckView.js` |
| r20 textSelection | selection language | text the user selected on a slide | `public/deckView.js` |
| r21 layoutTemplates* | artifact spatial | region boxes per template | `tools.js LAYOUT_TEMPLATES` |
| r22 templateChoice | selection categorical | template id | `public/studio.js` |
| r23 customSlide | artifact visual | slide built from template | `tools.js translateTemplate`, `public/studio.js` |

## Transformations

| process | step | code |
| --- | --- | --- |
| P1 | tool extract r1→r2 | `extractCells` |
| P1 | tool match →r3 | `matchDependencies` |
| P1 | tool translate →r4 | `renderGraph` (graphView.js) |
| P1 | human select →r5 | click graph nodes / cell checkboxes |
| P2 | human specify →r6 | spec form |
| P2 | tool extract →r7,r8,r9 | `extractSelected` |
| P2 | tool match →r10 | `matchContexts` |
| P2 | tool extract →r11 | `extractNotebookContext` |
| P2 | model_1 generate~ →r12 | `generateStoryline` (process2.js) |
| P2 | model_2 generate~ →r13 | `generateNarrative` |
| P2 | tool compose →r14 | `composeSlideTexts` |
| P2 | tool compose →r15 | `composeSnippets` |
| P2 | model_3 generate~ →r16 | `generateExplanations` |
| P2 | tool assign →r17 | `assignLayouts` |
| P2 | tool compose →r18 | `composeDeckGraph` |
| P2 | tool translate →r19 | `translateDeck` |
| P3 | human select →r20 | text selection on a slide |
| P3 | human modify →r19_2 | inline edit / drag / resize / delete elements |
| P4 | human select r21→r22 | template gallery |
| P4 | tool translate →r23 | `translateTemplate` |
| P4 | human modify →r23_2 | inline edit / drag in the studio |
| P5 | human modify r1→r1_2 | edit a cell in the notebook pane |
| P5 | tool modify r19→r19_3 | `syncDeck` |

## Open choices (default taken)

- Provider: local Claude Code CLI behind `callModel`.
- Persistence: browser localStorage; deck versions kept for undo.
- Layout: two-pane workspace (notebook + graph left, deck editor right) and a separate "Layout studio" tab for P4.
- Generation runs server-side and streams per-step progress as NDJSON.
