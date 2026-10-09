# System X — news illustration explorer

![Screenshot of the rebuilt app](screenshot.webp)

Built from the Human-AI grammar design in `design.json`. You paste a news article. A language model
suggests keywords, emotional tones and visual concepts. You pick subjects and artistic styles, and a
text-to-image step fills a gallery (the "Oeuvre") that you can then curate.

## Run

```bash
npm install
npm run build-styles   # process 8: builds data/style_kb.json (runs automatically on first server start if missing)
npm run dev            # API on :3001, UI on http://localhost:5173
# or: npm run build && npm start   → everything on http://localhost:3001
npm test && npm run typecheck
```

Requires the `claude` CLI on PATH. Every model call goes through `callModel()` in
`server/provider.ts`, which runs `claude -p --output-format json` with `CLAUDECODE` removed from the
environment. To use a different provider, replace that one function. The environment variables
`MODEL_1`, `MODEL_2` and `MODEL_3` pick the model alias for each role (defaults: sonnet, haiku, sonnet),
and `IMAGE_CONCURRENCY` sets how many images generate at once (default 3).

**Substitutions.** No image or embedding API is available:
- **model_3 (text-to-image):** the language model renders each prompt as a standalone SVG
  illustration. The SVG is checked and sanitised in `server/model3.ts`.
- **model_2 (sentence embedding):** the language model scores each text on 48 fixed visual and
  semantic axes, which gives a 48-dimensional vector. Queries and passages use different prompts
  (asymmetric search).

## Design → code

| Process | Transformation | Code |
| --- | --- | --- |
| 1 Suggest keywords and tones | model_1 generate | `suggestKeywordsAndTones` in `server/model1.ts`; "Analyze article" in `src/components/ArticlePanel.tsx` |
| 2 Expand keyword | human select → model_1 expand | ⤢ on keyword chip → `expandConcept("keyword")` |
| 3 Expand tone | human select → model_1 expand | ⤢ on tone chip → `expandConcept("tone")` |
| 4–7 Illustrate keywords / tones / keyword icons / tone icons | human select → tool_1 compose → model_3 generate | chip selection + "Illustrate …" buttons → `composeDefaultPrompts` in `server/tool1.ts` → `generateImage` in `server/model3.ts` |
| 8 Construct style knowledge base | tool_1 compose → model_1 generate → tool_1 compose → model_2 translate | `server/styleKb.ts`, `composeStyleDescriptionPrompts`/`describeStyles` (`model1.ts`), `embedPassages` (`model2.ts`); `STYLE_CATALOG` in `server/styles.ts` |
| 9 Search for styles | human specify → model_2 translate → tool_2 match | "Search styles" tab in `src/components/StyleBrowser.tsx` → `/api/styles/search` → `embedQuery` + `matchStyles` (`server/tool2.ts`) |
| 10 Styles for subject | human select → model_2 translate → tool_2 match | clicking a palette subject → `/api/styles/for-subject` |
| 11 Recommended styles | human select → tool_1 compose → model_3 | "Recommended for subject" tab → `source: subjectStyle` |
| 12 Searched styles | human select → tool_1 compose → model_3 | "Search styles" tab → `source: searchedStyle` |
| 13 Predefined styles | human select → tool_1 compose → model_3 | "Predefined styles" tab (`DEFAULT_EXPLORER_STYLES`) → `source: defaultStyle` |
| 14 Custom subject | human specify → tool_1 compose → model_3 | "Custom" tab, `src/components/CustomPanel.tsx` |
| 15 Custom prompt | model_3 generate | "Custom" tab, custom prompt box |
| 16 Headline | model_3 generate | runs automatically when an article with a headline is analysed (`analyze` in `src/App.tsx`) |
| 17 Subject palette | tool_1 compose | `composeSubjectPalette` in `src/palette.ts` |
| 18 Gallery | tool_1 compose → tool_1 translate | `enqueue` job queue in `server/tool1.ts`; `src/components/Gallery.tsx` polls `/api/gallery` |
| 19 Curate | human select → tool_1 modify → tool_1 translate | mark checkboxes + "Remove" → `removeImages` |

See `PLAN.md` for the full table of representations and `NOTES.md` for the decisions the design left open.
