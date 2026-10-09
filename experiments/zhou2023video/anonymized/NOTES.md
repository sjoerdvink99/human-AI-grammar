# NOTES — decisions the design did not determine

The design gives two expressions and nothing else: no name beyond "System X", no goal, no
descriptions, no representation descriptions, no references and no images. Everything below is
my choice.

## Domain / meaning of each representation
- **Domain**: personalised garment recommendation with virtual try-on. This was the single
  biggest decision; the rest follows from it.
- r1 = inspiration gallery of garment images; r2 = the garments the user likes (subset of r1).
- r3 = the user's full-body photo; r4 = garment category ∈ {top, outerwear, dress, bottom}.
- r5 = shop catalog (separate from r1), each item tagged with category and palette.
- r6 / r7 = 6-dimension style vectors (warmth, saturation, lightness, contrast, formality,
  pattern; 0–1) for the photo and for each liked garment, so they live in one space.
- r8 = palette verdict ∈ {warm, cool, neutral, bright}. The model also returns a one-sentence
  rationale, shown next to the verdict (not a separate representation).
- r9 = the catalog garment picked by tool_1.
- r10 = garment landmarks (two anchors = shoulder seams or waistband corners, two hem points).
- r11 = garment mask as a polygon (12–40 points).
- r12 = body pose: 9 joints (neck, shoulders, hips, knees, ankles).
- r13 = body-part boxes (head, torso, arms, legs).
- r14 = source region on r9 (polygon, anchors, hem midpoint, in pixels).
- r15 = target region on r3 (anchors, hem point, clip box, in pixels).
- r16 = composed try-on PNG; r17 = like / dislike.
- I read r12 and r13 as extracted from the photo (r3), and r10/r11 from the garment (r9). The
  expression does not say which image each spatial extraction is about.

## Pipeline behaviour
- Process 2 runs server-side as a job: all steps run one after another in the grammar's order
  (model_4 and model_5 could run in parallel but I kept the sequence). The UI polls every 1.5 s and
  reveals each state as it finishes.
- Prompts use only representations in the state before the step. model_3 also gets r10 as a hint,
  and model_5 gets r12, because they are present in that state.
- tool_1 match: exact category + palette first, otherwise same category only (with a visible note);
  ties go to the least-shown item, then id, so repeated runs rotate through matches.
- tool_2 select: per-category fit table (`FIT` in `server/tools.js`): shoulder anchors widened
  ×1.3 (top), ×1.35 (outerwear), ×1.15 (dress); bottoms anchor at a waist line 15% above the hips,
  ×1.35. Hem targets: just below hips (top), 30% to knees (outerwear), at knees (dress), ankles
  (bottom). Clip box = union of the relevant body-part boxes, expanded 12%. Missing joints are
  filled in from r13 boxes; if neither gives shoulders and hips the step fails with a message.
- tool_3 compose: polygon cut-out → non-uniform scale (anchor width, anchor-to-hem length) →
  rotation to the shoulder/hip line → paste at the anchor midpoint, clip, soft drop shadow. It is a
  2-D paste, not a cloth-warping model.
- Palette for uploaded catalog items is computed from mean non-background colour (HSV thresholds);
  seeded items carry their palette from generation.
- No loop in the design, so there is no "refine" loop. I added "Retry" on failed steps and
  "Regenerate" on finished model steps; both re-run from that step and recompute everything after
  it (the later outputs are overwritten, not versioned). "Find & try on" starts a new run; earlier
  runs stay in History.
- r17 is stored on the run and shown in History. It does not feed back into matching (the design
  has no step that consumes it).
- Limits: 1–8 liked garments are needed to start a run (so model_1 can view them all in one call).

## Model calls
- One function `callModel(role, {prompt, images, schema})` in `server/model.js`. It spawns
  `claude -p --output-format json --allowedTools Read --append-system-prompt <role system>`, with
  `CLAUDECODE` removed, cwd = `data/`. The prompt goes in on stdin and lists absolute image paths for
  the CLI to open with its Read tool.
- Every output is validated with zod. Coordinates are clamped to [0,1], boxes are normalised,
  left/right pairs are swapped into image order, and r7 must cover every liked garment. On invalid
  output it retries once, with the error added to the prompt. Timeout 240 s per call.
- Each model role has its own system prompt (style analyst, garment specialist/stylist, segmenter,
  pose estimator, human parser) and an optional `MODEL_n` env override. model_2 uses one config for
  both its evaluate and extract steps.

## Data, content, libraries
- Stack: Node 20 ESM + Express, a vanilla JS frontend with no build step, sharp (SVG rendering,
  compositing), multer (uploads), zod (validation), node:test.
- Persistence: JSON files in `data/` (likes, catalog-use counts, one file per run). Uploads are
  converted to PNG and resized (photos ≤900 px, garments ≤600 px).
- Seed content is generated: 16 gallery garments, 32 catalog garments (4 categories × 4 palettes ×
  2) as flat-lay SVG silhouettes with plain/stripe/dot patterns, and one mannequin photo. Users
  can upload their own photos, gallery images and catalog items.
- Local file paths are stripped from every API response.

## Layout and styling
- Three tabs: "1 · Taste" (process 1), "2 · Try on" (process 2), "Catalog" (r5 view and upload).
- Taste: responsive card grid with heart toggles. Each toggle saves immediately; there is no
  save button.
- Try on: sticky left panel (photo thumbnails + upload, category segmented buttons, liked strip,
  run button, history) and a right column showing the pipeline as step cards. Each card has an
  actor badge coloured by kind (human orange, model indigo, tool green), the operation, a status
  (spinner, duration, error), and a visualisation of what it produced: bar charts for r6/r7, a
  coloured chip for r8, image for r9, canvas overlays for r10 (points), r11 (polygon), r12
  (skeleton), r13 (boxes), r14/r15 (regions), and the large r16 with Like/Dislike beside the
  original photo and the verdict chip.
- Muted off-white theme, system font, a single green accent.

## Verification done
- `npm test`: 6 tests pass (palette rules, matching, pose fallback, select + compose for all four
  categories, JSON extraction).
- I ran three full process-2 runs (top, bottom, dress) against the real CLI on the sample
  mannequin. Each took ~40 s and every step completed. I checked the try-on images by eye: the
  first trouser placement was too low, so I moved the waist anchor up. Verdict and retry-from-step
  endpoints were exercised.
- I did not drive the frontend in a real browser. The JS passes a syntax check and is served
  correctly, but I have not clicked through the UI.

## Did the design remind me of a published system?
Yes, though only loosely: it reads like a **fashion recommendation + image-based virtual try-on**
pipeline. The step pattern (liked items → embeddings → compatibility judgement → retrieve a catalog
garment → garment landmarks + garment mask → human pose + human parsing → select regions →
compose → user rating) matches the classic try-on literature (VITON / CP-VTON-style pipelines that
use pose keypoints, human parsing and a garment mask before warping and composing), combined with
personalised outfit recommendation. I cannot name one specific paper with certainty.

Choices that came from that knowledge rather than from the design:
- The whole domain (garments, user photo, catalog, try-on).
- Reading r12 as pose keypoints and r13 as human parsing (body-part regions), and r10/r11 as garment
  landmarks and garment mask.
- Reading r4 as a garment category, and r14/r15 as garment source region and body target region
  used for warping.
- Reading r17 as a like/dislike rating of the try-on.

The palette verdict for r8, the style-vector dimensions, the fit table and the 2-D paste compositor
are my own simplifications. They are not taken from any system.
