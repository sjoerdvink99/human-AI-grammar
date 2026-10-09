# NOTES — decisions the design did not determine

The design gives only four expressions: no goal, no descriptions, no
representation descriptions, no references, no images. Everything below was my
choice.

## Interpretation

- **What the system is.** Read as interactive image restoration (inpainting):
  `damaged_image` + `mask` → train a `generator` (numeric = network weights) →
  translate it into a `restoration`. Processes 2 and 3 are refinement loops; 4 is export.
- **Mask semantics.** `mask` = pixels the generator must synthesize (damaged in
  process 1; "re-synthesize this" in process 3). Loss weight is 0 inside it.
- **`[model train]` in process 1.** Train a freshly initialized generator, from a fixed
  random noise input, to reproduce the damaged image outside the mask (masked MSE).
- **`[model train]` in process 2.** Fine-tune the *same* generator (generator_1 →
  generator_2) on `painted_image`; trusted pixels = outside the mask ∪ painted pixels
  (weight = paint alpha). Paint therefore acts as a soft colour hint the network
  reconciles with the image structure.
- **`[model train]` in process 3.** The state before training holds `restoration_1`
  and `mask_2` (no damaged image), so the target is the current restoration and loss
  weights are 0 inside `mask_2`. Fine-tunes the same generator.
- **`[model translate]`.** A deterministic forward pass of the generator on its fixed
  noise input (no `~` in the design, so no regenerate control; results are
  reproducible given the weights).
- **Initial iteration count.** Process 1 has no `[human specify]`, so it is fixed at
  1200 iterations (constant `INITIAL_ITERATIONS`). Paint/mask iterations default to 300
  (input 10–5000 with 100/300/800 presets).
- **Loops.** Each `train → translate` ending creates a `Round` (restoration, mask,
  generator weight snapshot, loss). All rounds are kept; hover previews, "Revert to this
  round" restores the generator weights, restoration and mask. Reverting and continuing
  appends new rounds (no branch tree).
- **paint_layer lifecycle.** Cleared after it is composed and trained on (it is absent
  from later states in the design).
- **export_choice values.** `png-full` (original full-resolution pixels outside the
  mask, upscaled restoration inside a 1-px-dilated, smoothly upscaled mask), `png-working`
  (raw generator output), `jpeg-full` (quality 0.92). Consequence: paint applied
  *outside* the mask appears only in the working-resolution export.
- **Stop early.** Training can be stopped; the partially trained generator is still
  translated and recorded as a round. (UI control on an existing step, not a new step.)

## Model provider (deviation from the experiment instruction)

The instruction said to implement every model step with `claude -p --output-format
json`. The design's model steps train network weights and output pixels, which a
language model cannot do, so I implemented them as a real generator trained locally
with **TensorFlow.js** behind one interface (`GeneratorProvider` in
`src/model/provider.ts`, `getProvider()` is the swap point). No step in this design is
a language step, so the Claude CLI is not invoked anywhere. No API key is needed.

## Model details

- Encoder–decoder with skip connections: 4 down levels (16, 32, 64, 128 channels;
  stride-2 3×3 conv + 3×3 conv), 4-channel 1×1 skip branches, bilinear upsampling,
  3×3 + 1×1 decoder convs, sigmoid RGB output. BatchNorm + LeakyReLU(0.2). ~577k params.
- 1×1 convolutions are implemented as dense layers over the channel axis (tfjs's
  generic conv filter-gradient kernel was the bottleneck; matmul is much faster).
- Input: fixed uniform noise U(0, 0.1), 32 channels. Each iteration adds Gaussian noise
  (σ = 0.03) drawn from a pool of 8 precomputed tensors with random sign (tfjs random
  generation runs on the CPU and was too slow per iteration).
- Adam, learning rate 0.01 for the first training, 0.005 for fine-tuning rounds; a new
  optimizer per round.
- BatchNorm runs in training mode for both training and translation (batch size 1).
- Working resolution: longest side 256 px, dimensions rounded to multiples of 16.
- Backend preference: WebGPU → WebGL → CPU (`?backend=` overrides). Measured in
  headless Chrome on an M3 Pro: ~80 ms/iteration on WebGPU (≈100 s for process 1),
  ~8 s for a 100-iteration refinement round.
- Live preview: translate every 25 iterations during training; loss read every iteration.

## UI / layout / styling

- Three columns: left = current process controls, centre = main canvas, right =
  generator panel + rounds history. Header with Upload and "Load sample".
- Process 1 is a single panel before the first restoration; afterwards processes 2/3/4
  are tabs "2 · Paint", "3 · Mask", "4 · Export".
- `generator` (numeric) shown as version badge, parameter count, iterations trained,
  last loss, backend and a log-scale loss sparkline — never raw weights.
- Mask shown as a pink/red tint; overlay toggle (auto-hidden after the first
  restoration so the result is visible); always shown while editing the mask.
- Brush: round hard brush 2–40 px (in working pixels), draw/erase toggle; paint mode has
  a colour picker and alt-click eyedropper.
- "Hold to compare with damaged image" button for before/after.
- Built-in synthetic sample (gradient sky, sun, mountains, grass with scratches and a
  blot, plus its exact mask) so the app can be tried without an upload.
- Plain CSS, neutral light theme, system font, one blue accent.

## Data formats

- Images: `ImageData` RGBA at working resolution; full-res original kept as a canvas.
- Mask: `Uint8Array` (W×H, 0/1). Loss weights: `Float32Array` (W×H, 0–1).
- Generator snapshot: array of cloned tfjs tensors (`model.getWeights()`).
- No persistence; everything lives in memory for the session.

## Libraries

Vite 6, React 19, TypeScript, `@tensorflow/tfjs` 4.22 + `@tensorflow/tfjs-backend-webgpu`,
Vitest. No component or state library (React state + refs).

## Verification

`npm run build` (tsc + vite) and `npm test` pass. Walked all four processes in headless
Chrome with Playwright: sample → mask → train (1200 it) → paint round → mask round →
revert to round 1 → export PNG full-res; every transformation was reached and the
download was produced.

## Did the design remind me of a published system?

Yes. The `[model train]` → `(generator: artifact numeric)` → `[model translate]`
pattern on a single damaged image with a mask strongly reminded me of **Deep Image
Prior** (Ulyanov, Vedaldi & Lempitsky, CVPR 2018), where an untrained convolutional
generator is optimized on one image from a fixed noise input and its inductive bias
fills masked regions. The interactive paint/mask/iteration loops suggested an
interactive DIP-based restoration tool built on top of it; I have a vague memory of
such work (interactive deep-image-prior restoration with user painting guidance) but
cannot name a specific paper with confidence, and did not look it up.

Choices that came from that knowledge rather than from the design:

- Interpreting "train" as per-image optimization from scratch, with a fixed noise
  input, and "translate" as a forward pass of that input.
- The skip encoder–decoder architecture, channel sizes (16–128, 4-channel skips),
  bilinear upsampling, BatchNorm + LeakyReLU, sigmoid output.
- Masked MSE loss; Adam at 0.01; input-noise regularization (σ ≈ 0.03); ~1000+
  iterations for the initial fit.
- Treating paint strokes as extra trusted target pixels during fine-tuning, and
  re-synthesizing an edited mask region by fine-tuning on the current restoration.
- Expecting the model's natural smoothness (texture is smoothed inside large holes) —
  I did not add any extra prior or post-processing to compensate.
