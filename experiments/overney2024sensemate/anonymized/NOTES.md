# NOTES — decisions the design did not determine

The design has 9 expressions and nothing else: name "System X", empty goal, empty description, empty
process names and descriptions, no representation descriptions, no references, no images. Identifiers are
opaque (`r1`…`r24`). So almost everything apart from the step structure was my decision.

## Domain and meaning of every identifier

| Decision | Choice |
| --- | --- |
| What the system is for | Qualitative coding of text (interviews/open feedback) against a codebook, with model-suggested coded passages |
| r1* / r3 | Corpus of text documents / the one being coded |
| r2 (artifact record) | The codebook: `{name, codes:[{id,name,definition,example}]}`. It also supplies the **fixed category set** for every categorical label (r4, r5, r10, r15, r22) |
| r4* | Document-level codes the human toggles on the document |
| r5 → r6, r7 | Selecting a code in the codebook extracts its definition (r6) and example quote (r7) |
| r8 (numeric) | Per-sentence salience 0–1 ("how much codeable substance") |
| r9* | Verbatim passages extracted by model_2 |
| r10*, r11* | One code and one confidence per passage |
| r12* / r13 | Suggestions `{text,start,end,codeId,confidence}` / the one under review |
| r14 | Verdict `accept` \| `reject` (no "unsure") |
| r15 | Code applied to the document as a result of the verdict (`codeId` on accept, `none` on reject) |
| r16 → r17 | A phrase selected inside the reviewed quote → an SVG strip showing where that phrase occurs across the document |
| r18 → r19 | The phrase with human-adjusted word boundaries → a saved excerpt (quotation) |
| r20* / r21* | Other sentences in the document sharing content words with the reviewed quote (plus the code's definition when accepted) / "applies" vs "doesn't apply" per sentence |
| r22, r23 → r24 | Code chosen from r4* ∪ codes in r12*, plus a span highlighted in the document → a manual coded segment |
| Process triggers | P1/P2/P4/P6/P7/P9 on user interaction; P3 on a "Suggest codes" button (re-runnable; a new round replaces the previous suggestions and their verdicts — no round comparison kept); P5 automatically server-side on every verdict; P8 automatically once r14 exists for the active suggestion |

## Stack and data

| Decision | Choice |
| --- | --- |
| Stack | Node 20, Express 4 (TypeScript via `tsx`), React 19 + Vite, Vitest; no UI library, no state library |
| Persistence | Single JSON file `data/store.json`, seeded from `data/seed.ts` (6-code "Remote work experiences" codebook, 4 synthetic documents I wrote) |
| Corpus/codebook editing | Not provided (no step in the design creates or edits r1/r2) |
| Sentence splitting | Regex on `.!?` and newlines, shared by server and client |
| Span representation | Character offsets `{text,start,end}` into the document; offsets are the source of truth, text is re-sliced server-side |
| Streaming | Process 3 progress is streamed as NDJSON stages (translate → extract → assign → compose → done) |
| API shape | REST endpoints listed in README |

## Model steps

| Decision | Choice |
| --- | --- |
| Provider | Claude Code CLI via `callModel()` (`server/llm.ts`): `claude -p --output-format json --json-schema <schema> --model <m> --system-prompt <s> --tools "" --no-session-persistence`, prompt on stdin, `CLAUDECODE` removed. Reads `structured_output`, falls back to parsing JSON out of `result` |
| model_1 vs model_2 | model_1 = `haiku` (salience scorer), model_2 = `sonnet` (extract + assign, two separate prompts); overridable with `MODEL_1`/`MODEL_2` |
| model_1 prompt | Numbered sentences; "score each 0–1 for codeable substance"; schema `{scores:number[]}`; validated to one score per sentence, clamped |
| model_2 extract prompt | Sentences annotated with salience; "extract 3–12 verbatim passages, prioritise high salience, skip <0.3"; schema `{spans:string[]}` |
| model_2 assign prompt | Codebook codes with definitions + full document + numbered passages; schema with `code` as an `enum` of codebook ids and `confidence` 0–1 |
| Context rule deviation | The codebook (r2) is not in process 3's states, but categorical labels need a fixed set; I treat the codebook's code list as that set and include it in the assign prompt |
| Validation (tool compose) | Passage must be found in the document (exact, then whitespace/quote/case-tolerant); code must be in the codebook (enforced in code, not only in the schema); confidence clamped (and 0–100 rescaled); duplicates dropped |
| Errors | Shown in a dismissable header banner; timeouts 180 s (model_1) / 300 s (model_2) |

## Layout, styling, interaction

| Decision | Choice |
| --- | --- |
| Layout | Three columns: left = documents + codebook (with definition/example card); centre = document header (document-code chips, applied-from-review tags, Suggest button with stage list) and reader; right = suggestion list + review panel |
| Reader | One sentence per row; a salience bar (r8) in a left gutter; suggestions as underlines in the code's colour — dashed = pending, solid + tint = accepted, dotted + faded = rejected; manual segments as a tinted background; active suggestion outlined |
| Colours | Fixed 8-colour palette assigned by codebook order; dark navy header |
| Suggestion list | Cards with code tag, confidence bar, ✓/✗ status; sort by position or confidence |
| Review panel | Code + definition, selectable quote, Accept/Reject, consequence ("→ document labelled X"), phrase map, excerpt editor, related passages with Applies/Doesn't apply, saved excerpts |
| Phrase map (r17) | 600×36 SVG: a baseline, ticks at sentence starts, a tall dark mark for the selected occurrence, lighter marks for other occurrences (case-insensitive) |
| Boundary editing (r18) | Four buttons (extend/shrink start, shrink/extend end) by whole words, with surrounding context shown; reset; "Save excerpt" |
| Manual coding | Select text in the reader → yellow panel with code chips limited to r4* ∪ r12* codes (empty-state hint if none) → "Save coded segment" |
| Extras not in the design | Delete buttons on excerpts and coded segments; sort toggle on suggestions. These are housekeeping, not new transformations |

## Verification

`npm run typecheck`, `npm test` (9 unit tests on all tool steps) and `npm run build` pass. I ran the full
process 3 against the real CLI (≈13 s, 8 valid suggestions for P01), called every endpoint, and drove the UI
in headless Chromium (load, select code, select suggestion, accept, related passages, phrase selection →
phrase map) with no console errors. Every transformation in the design can be reached from the UI.

## Did the design remind me of a published system?

Not of one specific system I could name with confidence. The structure (a corpus plus a record, documents
labelled with categories, a model that extracts spans and assigns labels with confidence, human
accept/reject, span selection and boundary editing) looks like the family of **LLM-assisted qualitative
coding / annotation tools** from HCI venues, e.g. CoAIcoder, CollabCoder, PaTAT, Scholastic, or
LLM-in-the-loop thematic analysis tools. I don't know any of them well enough to say this design is one of
them, and the process structure doesn't match any of them in detail that I remember.

Choices that came from that general background and not from the design:
- Reading the whole design as **qualitative coding with a codebook**. The roles and media were open to other
  readings (claim checking, document triage, NER annotation).
- Making r2 a **codebook with definitions and examples**, and making the process-2 extraction "show the
  definition and example". Codebooks in these tools usually work this way.
- Showing **confidence next to suggestions** and **accept/reject** as the verdict set, which is the usual
  pattern for reviewing model suggestions in those tools.
- Treating r19 as a **saved quotation/excerpt**, from qualitative data analysis software conventions
  (e.g. ATLAS.ti quotations).

The other choices were my own: salience as r8, the phrase-occurrence map as r17, term-overlap related
passages as r20, and the haiku/sonnet split. They were picked to make each step do something useful and
can be computed, not taken from any system.
