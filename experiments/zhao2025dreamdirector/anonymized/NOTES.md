# NOTES — decisions the design did not determine

The design has five processes and nothing else: no goal, no system or process descriptions, no representation descriptions, no references and no images. Every identifier is opaque (`r1`…`r23`). Everything below was chosen by me.

## Domain and meaning of the representations
- **Domain**: a grown-up and a young child co-create an illustrated picture book. I inferred this from the structure:
  `human_2` only ever *selects*, while `human_1` writes, evaluates and records audio, which suggests a child and an adult on one device.
  `model_2` turns instruction text into visuals, and the final `tool compose` combines page texts and page images into one multimodal artifact.
- **r1** is free text the adult pastes: something from the child's day, a lesson or a tale. **r2** is a child-friendly "story seed" retelling of it, 60–140 words.
- **r3*** is 6–10 short story elements (characters, objects, places, actions) taken from r2. **r4*** is the subset the child taps.
- **r5*** is a fixed set of 8 themes (friendship, courage, kindness, curiosity, sharing, family, nature, feelings), validated on the server. The design only says "categorical". The values are mine.
- **r6** is the main character and **r7** is the setting. Both are `artifact language` written by the adult.
- **r8*** is 3 story ideas, each with a title and a premise. **r9*** is the ideas the child picks (one or more allowed).
- **r10** is the adult's direction for the story: tone, length, lesson, things to avoid.
- **r11** is a story outline: title, a description of what the hero looks like, and 3–10 beats. I gave it a hero-look field because the next step (r12 → r13) draws pictures from it.
- **r12** is the cover/hero illustration prompt. **r13*** is 3 candidate cover pictures per round. **r15** is the picture the child chooses, which becomes the cover.
- **r14** is the adult's free-text feedback on the current round of pictures.
- **r16** is the full story (title + paragraphs, 200–450 words). **r17** is the adult's written review. **r18** is the adult's recording of reading the story aloud. **r19*** is the child's reaction stickers, from a fixed set of 6 (love, funny, exciting, scary, sleepy, read again).
- **r20*** is 4–8 page texts. **r21*** is one illustration prompt per page. **r22*** is one picture per page. **r23** is the composed book: an on-screen book plus a downloadable standalone HTML file.

## Following the design literally (and where that looks odd)
- r17 (review), r18 (narration) and r19 (reactions) are collected and shown, but **no later step uses them**. In the design, process 5 starts from r16 alone. So the book contains neither the audio nor the reactions, and the review does not change the story. I kept it that way and did not add steps.
- `r23` is composed only from r20 and r22, so the book has no title page. The download file name uses the story title.
- The P5.2 prompt (page prompts) sees only the pages, not the hero description or the chosen cover. Characters can therefore look different from the cover. I told the prompt to describe characters the same way on every page.
- `model_1 extract` has no `~`. The CLI has no temperature setting, so the step is not actually deterministic. The prompt tells the model to use only words that appear in the text.
- The P3 loop: each round of feedback creates a new prompt version (r12_1, r12_2, …) and a new round of 3 pictures. All rounds and prompt versions are kept, and the child can pick a picture from any round. The loop ends when the child picks a picture and the adult presses "Write the story".
- P4.2 includes the chosen picture in the model context as its alt text plus the SVG source, cut to 3500 characters. The same is done for the pictures given to P3.2.

## Model and provider
- Every model step goes through `callModel(role, prompt)` in `server/llm.js`. It runs `claude -p --output-format json --tools "" --no-session-persistence --system-prompt …` with the prompt on stdin, `CLAUDECODE` removed, and `cwd` set to the temp dir.
- **model_1** (writer) and **model_2** (illustrator) have separate system prompts and can use separate models (`MODEL_1`, `MODEL_2`).
- **Visuals**: no image API was available, so model_2 draws **SVG**. The server cleans it up (removes scripts, event handlers, foreignObject and external hrefs, and limits size). The app shows it via `<img src="data:image/svg+xml…">`, so any script left in the SVG cannot run.
- Prompts: one per operation, in `server/operations.js`. Each asks for one JSON object of a fixed shape.
- Output validation: `server/schemas.js` checks types, lengths and item counts, and checks that the number of page prompts equals the number of pages. If the output is invalid, the call is retried once with the error appended. If it fails again, the API returns 422.
- The 3 cover candidates use the same prompt plus 3 different composition hints, so the pictures differ.
- `MOCK_MODEL=1` gives canned outputs for tests and offline UI work.

## Stack, persistence and data formats
- Node 20 + Express 4 (the only dependency). The front end is vanilla ES modules with no build step. Tests use `node --test`.
- The backend is stateless: the client sends the representations each step needs. State is stored in `localStorage`. Audio is kept only in memory (as a blob URL) and can be downloaded as `.webm`.
- When a generative step is re-run, everything after it is cleared. For example, a new story clears the book. Changing the chosen picture clears the story.
- Half-finished generations interrupted by a page reload are marked "interrupted" and offer a retry.

## Layout, styling and interaction
- A single-page wizard with a step bar: Start → Pick pieces → Ideas → Pictures → Story → Book.
- Every card shows who acts: a blue "Grown-up" badge, an orange "Child" badge or a grey "AI" badge. Child cards are warm-tinted and use large tappable chips with emoji.
- Generative steps show spinners and step-by-step progress messages. Each has a regenerate button ("Try another retelling", "New ideas", "Write it again", "Remake the book"), and failed pictures have a per-picture retry.
- Steps that follow each other run automatically: adapt then extract; outline then image prompt then 3 pictures; pages then page prompts then pictures (3 at a time) then compose.
- Book view: picture and text side by side for each page. The HTML download uses a serif, print-friendly layout.
- Known limitation: the whole view is redrawn when an async step finishes, so a text field being edited at that moment loses focus.

## Did the design remind me of a published system?
Partly. The full pipeline reminded me of recent HCI research on **parent–child co-creation of AI-generated picture books / storytelling**. Examples are systems in which parents and children make illustrated stories with LLMs and text-to-image models (work in the line of "StoryBuddy" (Zhang et al., CHI 2022), which is about parent–AI–child storytelling, and later "co-creative picture book" systems for families). I do not recognise this exact sequence of 23 representations as one specific paper, and I did not look anything up.

Choices that came from that background knowledge rather than from the design:
- Reading `human_1` / `human_2` as **parent and child**, and the output as a **picture book**. The structure suggests this, but the design never says it.
- Reading `r18` (audio by human_1) as the **parent narrating the story** aloud.
- Reading `r5*` as **themes/values** and `r19*` as the **child's emotional reactions**, and the specific value lists.
- Child-friendly constraints in the prompts: ages 3–8, nothing scary, short sentences, a read-aloud rhythm.
- Splitting the work so the child picks while the adult types and judges, with role badges in the UI.
