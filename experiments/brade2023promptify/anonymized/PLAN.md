# PLAN — System X

The design has no goal, description, representation descriptions, references or images.
Meaning is inferred from the structure. The strongest reading is a **text-to-image prompt
exploration tool**: model_1 is an LLM that writes and rewrites prompts, model_2 is a text
embedding model over a table of example prompts, model_3 generates images, model_4 is an
image–text embedding/matching model (CLIP-like), model_5 captions images. Images are embedded,
projected to 2D, clustered, and the clusters' captions/keywords feed back into prompt refinement.

No image model or embedding model is available, only the Claude Code CLI. Every model step goes
through one function, `callModel(role, …)` in `server/model.ts`. Image generation (model_3) has Claude
write **SVG images**. Embeddings (model_2, model_4) have Claude score each item on a fixed set of
24 interpretable visual-semantic axes, so each item gets a 24-d vector.

## Stack (empty repo → recommended default, taken)
- Node 20, TypeScript, Express backend (`server/`), React + Vite frontend (`web/`), Vitest tests.
- State lives in the browser (React `useReducer` store in `web/state.ts`), persisted to localStorage.
  The server is stateless except for a disk cache of dataset embeddings (`data/cache/`).

## Representations

| id | type | contents (inferred) | file |
|---|---|---|---|
| r1 | instruction language | user's theme / topic | web/state.ts `theme` |
| r2 | instruction language | composed ideation prompt | server/tools.ts `composeIdeationPrompt` |
| r3* | artifact language | list of idea/subject phrases for the theme (versioned) | `ideas`, `ideasHistory` |
| r4 | artifact record | idea board record `{theme, ideas[], version}` | `ideaBoard` |
| r5 | instruction language | currently chosen idea | `chosenIdea` |
| r6 | instruction language | user feedback on the ideas | `ideaFeedback` (input) |
| r7 | instruction record | `{theme, ideas, feedback}` revision request | server/tools.ts |
| r8 | artifact tabular | CSV of example prompts (`data/prompts.csv`) | data/ |
| r9* | artifact language | prompt column rows | server/dataset.ts |
| r10* | artifact numeric | 24-d embeddings of r9 | server/dataset.ts (cached) |
| r11 | instruction language | user's description of what they want (search query) | `query` |
| r12 | artifact numeric | query embedding | server |
| r13* | artifact language | top-k nearest example prompts | `references` |
| r14* | instruction language | composed prompt-writing requests (idea + description + example) | server/tools.ts |
| r15* | instruction language | candidate image prompts | `candidates` |
| r16 | instruction language | current image prompt (versioned, history kept) | `prompt`, `promptHistory` |
| r17* | artifact language | fixed visual-concept vocabulary | data/vocabulary.json |
| r18* | artifact language | fixed prompt-writing guidelines | data/guidelines.json |
| r19 | instruction language | negative prompt ("avoid") | `negative` |
| r20 | instruction record | generation settings `{count, style, background}` | `settings` |
| r21* | artifact visual | generated SVG images `{id, svg, prompt, negative, settings}` | `images` |
| r22 | artifact visual | selected image | `selectedImageId` |
| r23 | artifact language | caption of r22 | `imageCaptions` |
| r24* | artifact language | vocabulary keywords matched to r22 | |
| r25* | artifact language | suggestion chips (keywords + caption phrases not in prompt) | |
| r26 | instruction language | suggestions chosen by user | |
| r27 | instruction language | composed rewrite request | server/tools.ts |
| r28* | artifact numeric | image embeddings | `imageEmbeddings` |
| r29 | artifact spatial | PCA 2-D projection | web/tools/layout.ts |
| r30 | artifact spatial | normalized, overlap-reduced layout (versioned) | `layout` |
| r31 | artifact visual | the image map canvas | web/components/ImageMap.tsx |
| r32* | label categorical | k-means cluster label per image | `clusters` |
| r33 | artifact visual | cluster legend | ImageMap legend |
| r34 | instruction numeric | spacing slider value | `spacing` |
| r35* | artifact language | captions for all images | `imageCaptions` |
| r36* | artifact language | matched keywords per image | `imageKeywords` |
| r37* | artifact record | `{imageId, cluster, caption, keywords}` | web/tools/clusters.ts |
| r38* | artifact record | per-cluster keyword frequencies | |
| r39* | artifact record | per-cluster caption term frequencies | |
| r40 | selection categorical | selected cluster | |
| r41*/r42* | artifact language | keywords / caption terms of selected cluster | |
| r43 | instruction language | terms picked by user + direction (add / emphasize) | |
| r44 | instruction language | composed cluster-refinement request | server/tools.ts |
| r45* | artifact language | distinct prompts that produced images | derived from r21 |
| r46* | selection categorical | prompts chosen as filter | `promptFilter` |
| r47* | artifact visual | filtered images | |
| r48* | selection categorical | images chosen for removal | `marked` |

## Transformations (by process)

| P | step | implementation |
|---|---|---|
| 1 | tool compose r1→r2; model_1 expand~ →r3*; tool compose →r4; tool select →r5 | `POST /api/ideas` → `composeIdeationPrompt`, `callModel('model_1')`; client `composeIdeaBoard`, `selectDefaultIdea` |
| 2 | human specify r6; tool compose r7; model_1 modify~ r3_2; compose r4_2; select; loop | feedback box + "Revise ideas" → `POST /api/ideas/revise`; history kept and switchable |
| 3 | human select r5 | idea chips |
| 4 | tool select r8→r9*; model_2 translate →r10* | `server/dataset.ts` on startup/first use, batched, cached on disk |
| 5 | human specify r11; model_2 translate r12; tool_2 match r13*; compose r14*; model_1 expand~ r15*; select r16 | "Describe" field + "Write prompts" → `POST /api/prompts` |
| 6 | human select r16 from r15* | candidate list |
| 7 | human modify r16 | prompt textarea |
| 8 | human specify r19+r20; model_3 generate~ r21*; human select r22; model_5 caption r23; model_4 match r24*; compose r25*; human select r26; compose r27; model_1 modify~ r16 (loop) | Generate panel; image click → inspector → `POST /api/caption`, `/api/match`, `/api/refine` |
| 9 | model_4 translate r28*; tool_3 PCA r29; tool_1 normalize r30; compose canvas r31 | `POST /api/embed-images`; `web/tools/layout.ts`; `ImageMap` |
| 10 | tool_4 k-means r32*; compose canvas+legend | `web/tools/kmeans.ts` |
| 11 | human drag image → r30_2 | ImageMap drag |
| 12 | human spacing slider r34 → tool modify r30_3 | `spreadLayout` |
| 13 | model_5 captions r35*; model_4 match r36*; compose r37*; extract r38*/r39* | "Analyze clusters" → `/api/caption`, `/api/match`; `web/tools/clusters.ts` |
| 14 | human select cluster r40; extract r41/r42; human select terms r43; compose r44; model_1 modify~ r16_4 | Cluster panel → `POST /api/refine-cluster` |
| 15 | human modify r19 | negative-prompt field |
| 16 | human select prompts r46*; tool filter r47*; recompose r31_5 | prompt filter list |
| 17 | human select images r48*; tool remove r21_2; recompose r31_6 | shift-click marking + "Remove" |

## Open choices (default taken)
- Provider: Claude Code CLI behind `callModel`; models per role via env (`MODEL_1`…`MODEL_5`), defaults sonnet for model_1/model_3, haiku for 2/4/5.
- Persistence: localStorage for session state; disk cache for dataset embeddings.
- Layout: three columns — left workflow (ideas → prompt → generate), center image map, right inspector/clusters.
