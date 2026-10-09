# NOTES — decisions the design did not determine

The design (`design.json`) fixes the five processes, the representations and their roles/media, and the actors (model_1, model_2 = language models; tool_1 = Lexical-based history/provenance tracker; tool_2 = trace aggregation and annotation tool; tool_3 = interactive text renderer). It names four marks (masking tape, smudges, eraser crumbs, residual glue), blue ghost text for rationales, and three audiences. It has no references and no images. Everything below was my choice.

## Stack and infrastructure
- **Stack**: Vite + React 19 + TypeScript frontend, Express backend run with `tsx`, one `package.json`. Chosen as the smallest setup that can host Lexical (the design names Lexical for tool_1).
- **Editor**: Lexical 0.53 with `RichTextPlugin`, `HistoryPlugin` (undo), `OnChangePlugin`. No toolbar; bold/italic only via keyboard shortcuts.
- **Persistence**: one JSON file per document in `data/`. No accounts or auth; anyone with the link can write or read.
- **Routing**: hash routes `#/`, `#/write/:id`, `#/read/:id[?role=…]`.
- **Model provider**: Claude Code CLI via `callModel()` (`server/llm.ts`): `claude -p --output-format json --tools "" --system-prompt …`, with the prompt sent on stdin, `CLAUDECODE` removed, and cwd set to the OS temp dir so no project CLAUDE.md is loaded. 120 s timeout. Default CLI model unless `CLAUDE_MODEL` is set. `MOCK_MODEL=1` returns canned outputs for tests. No streaming: the CLI's JSON mode returns the whole result at once, so the UI shows "Generating…" / "Preparing the process view…" states instead.
- **Tests**: Vitest unit tests for tool_1, tool_2 and model_2 output validation. A Playwright walkthrough script (`scripts/ui-walkthrough.cjs`) drives all five processes against the running app.

## Data formats
- **draft**: the serialized Lexical editor state, plus plain text. AI text is a custom `ProvenanceTextNode` (type `provenance-text`) carrying `interactionId` and `outputId`. Provenance is also kept in Lexical NodeState, because Lexical turns split pieces (e.g. after pressing Enter inside AI text) into plain TextNodes. A node transform converts them back. Typing *inside* AI text stays in the node and counts as a human revision. Typing at its edges creates plain human text (`canInsertTextBefore/After = false`).
- **prompt / ai_output**: an `Interaction` holds one prompt and *all* its generations. Each generation has a status: `pending`, `superseded` (replaced by Regenerate), `discarded`, or `inserted`. Each interaction can be inserted only once. It also stores the selected text and up to 60 characters before the cursor (`anchorBefore`), which places marks for AI text that never made it into the document.
- **editor_history (graph)**: nodes `prompt`, `ai_output`, `passage_version`, `passage`; edges `prompted`, `regenerated`, `inserted_as`, `revised_to`. Rebuilt on every autosave (800 ms debounce) from the editor state. A versioned `Snapshot` (word count plus the current text of each AI passage) is added whenever something changed. Full editor states are not kept per version, only the latest one.
- **"Changed share"** of AI text (smudge intensity): 1 − 2·LCS/(|a|+|b|) on whitespace-separated words, comparing the inserted output with the current passage.
- **relevant_traces**: one trace per interaction.
- **feedback_labels**: fixed set `generation, paraphrase, polish, expansion, summary, ideation, critique, other`. Any value outside the set is coerced to `other` in `parseLabels`. Labels are cached per (prompt, response) hash so unchanged traces are not reclassified.
- **process_schema**: nested `document → paragraphs → segments (text, traceId?) + anchors (offset, traceId)`, plus a `traces` map with marks and revealable content (prompt, rationale, original output, earlier generations, discarded text, revision versions), a `margin` list for marks that cannot be placed in the text, and a summary (AI share, counts, label counts). It has a `version`, and `tool_2 modify` bumps it.
- **Selections** (`prompt_mark`, `revision_mark`, `annotation_target`): client state holding a trace id and a mark type. The "spatial" aspect is the mark's position in the rendered document.

## Per-audience levels of detail (tool_2 select / assign)
- **General reader**: only AI passages still in the text. They get single-layer masking tape and eraser crumbs (prompt). No smudges, no glue, no labels. Tape is not clickable.
- **Academic reviewer**: AI passages still in the text. Tape is stacked by the number of regenerations, smudges show human revision, crumbs show the prompt, and labels show the kind of help. Clicking the tape shows earlier generations and the text as first inserted. No glue: rejected suggestions are left out.
- **Teacher**: everything above, plus residual glue for discarded, pending, or inserted-then-deleted AI text. This includes pure feedback requests that were never inserted. It also gets one extra tape layer when the writer revised the passage over time, and revision versions on tape click.
- "Classifies AI feedback **when applicable**" became: model_2 runs only for the teacher and the academic reviewer.
- Smudge: shown for any change above 0, with intensity max(0.15, changed share).

## Mark visuals (tool_3)
- **Masking tape**: a translucent beige background with diagonal fibre texture and dotted "torn" ends on the passage. Stacked layers are offset box-shadows.
- **Smudge**: a grey text-shadow blur plus a radial grey wash, both scaling with intensity.
- **Eraser crumbs**: a small SVG cluster of pink-grey fragments after the passage, as a button.
- **Residual glue**: a translucent yellow SVG blob with a highlight, showing a count when there are several. It sits after the passage, or at the anchor position for never-inserted text, or in a "could not be placed" margin list.
- **Ghost text**: an inline grey italic block below the mark, with small-caps tags ("prompt", "earlier AI generation 1", "discarded AI text" struck through). The rationale is blue italic below the prompt. "Temporarily displays" means one reveal at a time; clicking the mark again, pressing Esc, or clicking elsewhere hides it.
- **Label chip**: a small lavender pill after the crumbs.
- **Typography**: Georgia serif document on a "paper" card over a warm desk-grey background, with a side panel showing a legend and a summary (AI share bar and counts).

## Interaction details
- **Writer page**: the editor on the left and the assistant panel on the right. The prompt goes to model_1 together with the full draft text and the current selection. Pending suggestions offer **Insert** (after the selection or at the cursor), **Replace selection** (only if text was selected), **Regenerate**, and **Discard**. Cmd/Ctrl+Enter sends the prompt. The panel lists past interactions with their statuses. Inserted AI text is lightly tinted in the editor.
- **Reader page**: process 2 starts when the document is opened. A "Who is reading?" card picker comes first (skipped with `?role=`), and a role switcher sits in the top bar.
- **Process 5** lives in the writer's **Preview & annotate** tab. The writer chooses an audience to preview (teacher by default). In "Annotate marks" mode, clicking any mark (tape, crumbs, glue) opens an inline box showing the prompt and a textarea. Saving calls `tool_2 modify` and re-renders. "Try as reader" shows the reader behaviour. A rationale belongs to the *interaction*, so all audiences see it with the prompt. An empty rationale removes it.
- Schemas are cached in server memory per document and role. Any save clears the cache, and a rationale update modifies the cached schemas.

## Model prompts
- **model_1 (generate)**: system prompt "You are an AI writing assistant embedded in a document editor … return ONLY the text … no preamble, no quotes and no markdown … if the request asks for feedback or ideas, return the feedback as short plain prose … match the language, tone and style". The user message holds `<document>`, an optional `<selected_text>`, and `<request>`. Code fences are stripped, and empty output is an error.
- **model_2 (assign)**: system prompt defining the eight labels and asking for only a JSON array `[{"id","label"}]`. The user message holds the reader role, the document (first 12,000 characters), and the traces (id, prompt, AI response). It retries once on unparsable output, then falls back to `other`.

## Verification
- `npm run typecheck`, `npm test` (8 tests) and `npm run build` pass.
- An API walkthrough with real CLI calls covered processes 1, 2 and 5. A headless browser walkthrough (`scripts/ui-walkthrough.cjs`) covered all five processes: prompt, regenerate, insert, edit and split inside AI text, discard, teacher view, crumbs → prompt ghost, tape → earlier generations, glue → discarded text, Esc hides, rationale saved and shown as blue ghost text, general-reader view without glue.

## Did the design remind me of a specific published system?
Partly. The general idea of recording human-LLM writing interactions and showing the provenance of AI-written text to readers and teachers reminded me of **HaLLMark** (Hoque et al., CHI 2024, "HaLLMark Effect: Supporting Provenance and Transparent Use of Large Language Models in Writing…"). It records prompts and AI responses, highlights AI-contributed text, and shows how much of the text came from the AI. I don't know a published system using the specific material metaphor (masking tape, smudges, eraser crumbs, residual glue, blue ghost text) or the three-audience split, so I designed those visuals and the per-role filtering myself from the design's wording.

Choices influenced by that prior knowledge rather than by the design:
- the **"% of text written by AI" summary bar** in the reader side panel;
- linking each AI passage in the final text to its originating prompt and **measuring how much the writer changed it** (word-level diff), which I then used for smudge intensity;
- keeping **every generation of an interaction** (including regenerations) as part of the provenance record.

The rest (role-dependent filtering, the label set, the ghost-text presentation, the Lexical NodeState approach, the anchor mechanism for never-inserted suggestions) came from the design text and my own engineering judgment.
