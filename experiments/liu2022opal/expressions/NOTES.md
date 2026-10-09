# NOTES — decisions the design did not determine

The design gives 19 expressions only: no goal, no description, no process descriptions, no representation
descriptions, no references, no images. Everything below was my choice.

## Purpose and overall structure
- Read the whole as a tool that helps someone illustrate a news article: article → keywords/tones → icons →
  styles → images → gallery. The name "headline" and "article" drove this reading.
- One single-page app with three tabs (Article · Style explorer · Custom) and an always-visible gallery column
  on the right, because process 18 gathers the output of every generating process into one gallery.
- Triggers (none given): P1 on a "Find keywords & tones" button; P2/P3 on a per-chip "⤵ icons" button; P4–7, P11–15
  on "Generate" buttons; P16 on "Illustrate headline"; P8 automatically at server start (cached); P9 on Search/Enter;
  P10 on "Recommend styles"; P17 recomputed whenever a selection changes; P18 recomputed whenever any image collection
  changes; P19 on "Discard selected".
- Re-analysing an article clears keywords, tones, icons and their selections (but not the gallery).

## Stack and libraries
- Node 20 + Express 4 backend; vanilla ES-module front end with no build step; `node:test` for unit tests.
  No other dependencies.
- State lives in the browser (localStorage); the server is stateless except the style knowledge base cache
  (`data/style_kb.json`).

## Models (provider and prompts)
- All model calls go through `callModel()` in `server/llm.js`, which spawns `claude -p --output-format json
  --model <m> --tools "" --no-session-persistence --system-prompt <role prompt>` with `CLAUDECODE` removed and
  the prompt on stdin, cwd = OS temp dir.
- model_1 (text) = `haiku`. Prompts: (a) return 5–10 keywords (1–4 words, concrete subjects) and 3–6 tones (1–2 words);
  (b) 6 concrete, drawable objects or simple scenes that symbolise a keyword/tone; (c) one batched call that writes a
  1–2 sentence visual description for every catalog style.
- model_2 (embedding) = `haiku` acting as an embedding function: there is no embedding API, so the model rates text
  0–10 on 32 fixed, named semantic axes (dark, playful, geometric, nostalgic, …); vectors are L2-normalised. Style
  records are embedded as "name: description"; subjects as "an illustration of <subject>"; queries as typed.
- model_3 (image) = `sonnet` producing a 512×512 SVG, because no image-generation API is available. Output is
  validated (must contain `<svg>…</svg>`, ≤150 KB) and sanitized (scripts, foreignObject, event handlers and
  external hrefs removed) and shown through `<img src="data:image/svg+xml…">`.
- JSON outputs are parsed leniently (fences/prose stripped) and validated in code (`cleanList`: strings only,
  trimmed, deduplicated, length limits, item-count limits); one retry on invalid output.
- Image requests: one HTTP request per prompt so tiles fill in as each finishes; server queue limits to 3 concurrent
  model_3 calls; failed tiles show the error and a Retry button; tiles pending when the page closed become "interrupted".

## Data formats
- Prompt composition (tool_1 compose): every selected subject × every style → `"<subject>, in the style of <style>"`.
  Headline prompt: `An editorial illustration for the news headline: "<headline>"`. Custom prompt sent verbatim.
- Image record: `{id, subject, style, prompt, svg, status: pending|done|error, error, createdAt}`, stored per producing
  collection (`keyword_images`, `tone_images`, … `headline_image`).
- Gallery record adds `source` (the collection); gallery is sorted newest first.
- `custom_image` and `headline_image` are singular in the design, so a new generation replaces the previous one.
- Style knowledge base record: `{name, description}`; recommendation: `{name, description, score}`, top 8.
- tool_2 match = cosine similarity after subtracting the knowledge-base mean vector (so axes shared by all styles
  don't dominate).
- Subject palette = union of selected keywords, tones, keyword icons and tone icons, case-insensitively deduplicated,
  in that order.
- Discarded images are removed from storage, not just hidden; no undo (the design has no restore step).

## Fixed lists
- default_generation_styles: flat vector illustration, minimal line art, bold editorial poster, soft watercolor.
- default_explorer_styles: pop art, art deco, ukiyo-e woodblock print, bauhaus geometric, pixel art, blueprint
  technical drawing, stained glass, paper cut-out collage.
- style_catalog: 36 named art styles (server/styles.js).
- These are shown but not editable, since the design has no human step that changes them.

## Layout and styling
- Warm off-white background, white cards, one blue accent, red for discard. Chips for keywords/tones/icons/styles
  (selected = blue fill + check), a separate "⤵ icons" segment on keyword/tone chips for the single-select expand.
- Icons are grouped under the keyword/tone they came from.
- Recommendations are a list of rows with checkbox, name, description and similarity score.
- Each explorer card (search, subject recommendations, default styles) has its own subject menu, because the design
  keeps `searched_style_subject`, `style_subject` and `default_style_subject` as separate selections.
- Gallery tiles: square image, subject, style, and which process produced it; prompt on hover; click marks for
  discard (red outline and ✕).

## Verification
- `npm test`: 8 unit tests pass; `npm run check` passes.
- Ran the server and drove the real page through jsdom against it: P1, P2, P3, P4, P5, P6, P7, P9, P10, P11, P12, P13,
  P14, P15, P16, P17, P18, P19 were all triggered from the UI; P4/P13 images were generated by the real model and
  rendered; discard reduced the gallery 5 → 4. P8 built a 36-style knowledge base; searches returned sensible
  matches (e.g. "gritty and urgent, like a protest poster" → constructivist propaganda poster, linocut, expressionism).
- Not checked in a real visual browser (none available here), so layout is unverified by eye.

## Did the design remind me of a published system?
Yes. The structure — news article → keywords and tones → expanded icons → style search/recommendation →
text-to-image generation → gallery for picking — strongly resembles **Opal** (Liu, Qian, Chilton et al., "Opal:
Multimodal Image Generation for News Illustration", UIST 2022), which used GPT-3 for keywords/tones/icons and
VQGAN+CLIP for images.

Choices influenced by that knowledge rather than by the design:
- Interpreting the domain as *news* illustration and phrasing model_1 prompts for an editorial illustrator.
- Describing icons as "concrete, easily drawable objects that symbolise" a keyword/tone, and expanding tones into
  icons the same way as keywords.
- The "`<subject>`, in the style of `<style>`" prompt template and crossing every selected subject with every style.
- Treating the gallery as the place where the user curates generated images.
- The headline-illustration prompt wording ("editorial illustration for the news headline").
Everything else (SVG image substitute, axis-rating embeddings, the style lists, layout, persistence, validation)
came from the constraints of this run, not from Opal.
