# NOTES — decisions the design did not determine

The design gives only the three process expressions. Goal, descriptions, representation
descriptions, references and images are all empty. Everything below was my choice.

## Interpretation
- **Purpose.** From the identifiers (article, news_information, framing, premise, script,
  characters, backgrounds, shots, storyboard), I read the system as turning a news article
  into a short *narrative/illustrated* news video. The output is a storyboard, not a rendered video.
- **Process triggers.** There are no descriptions, so the processes are sequential tabs. P2 starts when the
  user accepts a script (script_2 exists). P3 starts when the user accepts the visuals (visual_details_2 and the v2 images exist).
- **Chaining.** Steps with no human step between them run as one action. For example, "Use premise & write
  script" runs P1.4 → P1.5 → P1.6 → P1.7, and P1.8 renders the result. "Generate visual details" runs P2.1 → P2.2 → P2.3.
- **model_2 match.** Its input state is premise_2 + script (the article is *not* in that state).
  So it aligns script spans to **premise elements** (key messages, characters, setting, angle).
  It does not fact-check against the article. The highlighted script shows a coverage legend that flags premise
  elements with no matching span.
- **highlighted_script (visual).** A rendered view: the script with coloured `<mark>`s, one colour per
  premise element, and hover-to-focus from the legend. It is computed client-side and not stored.
- **Second rounds.** The design has exactly one modify round for script and visual details.
  The UI lets the user edit again, and each further edit overwrites v2 (script_2 / visual_details_2). Only v1 and the latest v2 are kept,
  with "Compare with v1" toggles.
- **No-change modify.** "Accept script as is" and "Accept visuals (no edits)" are the human-modify steps
  with no edits. They carry v1 forward as v2, and spans and images are carried forward, not recomputed.
- **Image carry-forward.** In P2.6, images whose composed prompt did not change are reused, not
  redrawn. Each image also has a "regenerate" control.
- **P3.1 input.** The model receives the script, visual details, and the *names* of the
  available character/background images, not the SVGs themselves, to keep the prompt small. The
  SVGs are passed in P3.2/P3.3: each shot prompt includes the background and character SVGs as
  references, so model_3 can keep the look consistent.
- **Downstream invalidation.** Changing an upstream representation clears everything after it
  (`clearAfter` in `src/state.ts`).

## Representation contents (inferred)
- news_information: headline, summary, who/what/when/where/why/how, key_facts[], quotes[{speaker, quote}], stakeholders[].
  Quotes are filtered in code to ones that appear in the article.
- framing: a fixed set of six values. Five are the classic news frames (human interest, conflict, economic
  consequences, responsibility, morality), plus "explanatory".
- premise: title, logline, framing, angle, target_audience, tone, duration_seconds (clamped 15–300),
  key_messages[], characters[{name, role, description}], setting.
- script: plain screenplay text (SCENE headings, `NAME:` lines, NARRATOR for voice-over).
- matched_spans: {text, element_kind, element, start, end}. Code checks that each text is an exact
  substring of the script and that each element exists in the premise, and drops overlapping spans.
- visual_details: style, color_palette (validated hex), characters[{name, appearance, clothing}],
  backgrounds[{name, description, lighting}].
- shot_descriptions: shot_number, background (forced to an existing background), characters
  (filtered to existing ones), camera, action, narration, duration_seconds.
- storyboard: title, logline, style, script, shots (+ SVG). Shown as a shot list and a filmstrip,
  and exportable as a standalone HTML file.

## Models and prompts
- Provider: one function, `callModel()` in `server/llm.ts`. It runs the Claude Code CLI with `--tools ""`,
  `--no-session-persistence`, a custom `--system-prompt`, and `--json-schema` for every record output
  (it reads `structured_output`).
- Roles: model_1 = writer/producer/art director (`sonnet`), model_2 = matcher (`haiku`),
  model_3 = illustrator (`sonnet`). Each can be overridden with an env var.
- **model_3 draws SVG**, because no image-generation API is available. The output is sanitised (scripts,
  foreignObject, event handlers and external hrefs are removed) and shown through `<img>` data URLs. Characters use a 400×600
  canvas and backgrounds/shots use 960×540.
- The prompt texts are in `server/steps.ts`, one per operation. Each prompt is built only from the
  representations in the preceding state.

## Stack, layout, styling
- Vite + React + TypeScript frontend, Express + TypeScript (tsx) backend, Vitest for the tool steps.
  No UI library and no state library.
- Persistence: localStorage only.
- Layout: a sticky header with four tabs (Article & premise / Script / Visuals / Storyboard) and stacked cards with
  step tags ("P1 · premise"). Tabs unlock as their inputs exist.
- Styling: a neutral light theme with indigo accent, monospace script view, pastel highlight colours,
  and an image gallery with portrait cards for characters and landscape cards for backgrounds and shots.
- Generative states: a spinner and status line naming the acting model role, per-image pending/error
  states, regenerate buttons, and errors shown inline. Image generation runs 3 at a time from the client.

## Verification
- `npm run typecheck`, `npm test` (6 tests on tool steps), `npm run build` all pass.
- I called every model endpoint against the running server with a sample (fictional) article:
  extract 8s, premise 9s, script 9s, match 17s ×2, visual details 14s, images 15–20s each, shots 11s.
  The composed storyboard HTML was produced. I did not click through the UI in a browser, and I did not look at the generated SVGs.

## Did the design remind me of a published system?
Somewhat. The pipeline (news article → framing → premise → script → visual details/characters →
shots → storyboard) resembles research prototypes on **AI-assisted news video or "news-to-short-video"
creation**. Examples are recent HCI work on turning news articles into short videos for social media, and
storyboarding tools such as those that generate characters and backgrounds before composing shots.
I cannot name one specific paper with confidence, so I did not model the app on a particular system.
These choices came from general domain knowledge and not from the design:
- the six framing categories (Semetko & Valkenburg's news frames, plus "explanatory");
- the 5W1H structure of news_information;
- the idea that characters are drawn separately from backgrounds and reused as references when drawing shots, for
  visual consistency, which is common in storyboard-generation tools;
- camera shot types (wide/medium/close-up) in shot descriptions.
