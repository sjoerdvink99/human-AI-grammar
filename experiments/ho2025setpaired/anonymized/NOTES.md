# NOTES — decisions the design did not determine

The design has 8 processes with only types (role + medium) and anonymous identifiers (`r1`…`r22`).
It has no goal, no description, no representation descriptions, no references and no images.
So **everything about the domain and the content is my choice.** The design fixed only the structure:
which actor does which operation, on which media, in what order.

## Domain interpretation (the biggest choice)
- **Domain:** an interactive picture-book reading companion for a parent (human_1) and a child (human_2).
  Why: a multimodal collection one item is picked from, a model that picks categories and then generates a set of records,
  delivery of those records one by one through TTS to a *second* human who answers with a categorical choice, and a mode where
  the *first* human turns a record into audio themselves. That combination fits "questions asked while reading a storybook".
- r1/r5 storybook (pages of text + illustration); r2 question-type definitions; r3 exemplar questions; r4 generation guidelines;
  r6 settings (child age, number of questions, focus); r7 composed request; r8 question types chosen by the model;
  r9 multiple-choice questions anchored to pages; r10/r11 the question being edited or regenerated; r12/r13 composed modify requests;
  r14 reading mode (`ai_led` / `parent_led`); r15 session plan (mode + slots: question, page, enabled, order);
  r16/r21 the current question; r17 voice tone (cheerful/curious/gentle/excited/calm); r18 TTS WAV; r19 page + question card + playing audio;
  r20 the child's answer choice or "say it again"; r22 the parent's recorded voice.
- **r17 as "voice tone"**: the design says only that a model picks a category before TTS. Tone, which changes the speaking rate, was my pick.
- **r20 → tool select**: "Say it again" repeats the same question; any answer choice moves on to the next one. The app gives no right/wrong feedback, because the design has no evaluation step. It shows only a neutral "Thanks! Let's keep reading…".
- **Process 8**: I read it as "parent-led reading". The tool picks the next question in the plan, and the parent asks it aloud while the app records it. Recordings play back in that view. They are *not* reused in process 7, because r22 is not in process 7's state.
- **Mode r14** decides which reading view the "Read" tab opens (process 7 for `ai_led`, process 8 for `parent_led`).
- Process 4 "model modify" keeps the questions whose type is still allowed (same id) and replaces the others. Process 3 regenerates one question in place, keeping its id.

## Data formats
- Question: `{id, page (0-based), type, question, choices[3], answer ∈ choices}`. All model outputs are validated on the server. The checks: type is in the allowed set, page is in range, exactly 3 distinct choices, and the answer is one of them. If a reply fails, the server retries once and feeds the validation error back to the model.
- Plan: `{mode, slots[{questionId, page, enabled}]}`. Slots are visited in page order. Within a page, the parent's ordering applies.
- Model replies are JSON, extracted from the CLI's `result` field. Code fences and surrounding prose are tolerated.

## Model prompts
- There is one prompt per model operation in `server/operations.ts`: `selectQuestionTypes`, `generateQuestions`, `modifyQuestion`, `retypeQuestions` and `selectTone`. All share a short system prompt ("help parents prepare reading-time questions… JSON only").
- Each prompt is built only from the representations in the preceding state. Generation gets the guidelines (r4), the type definitions (r2), the exemplars (r3, as few-shot), the settings (r6), the book text and the selected types (r8).
- Default guidelines (editable in the UI): short warm questions, at most 15 words, answerable from the page, 3 choices, spread across pages, nothing scary.

## Libraries and infrastructure
- Vite + React 19 + TypeScript for the UI, and Express run with `tsx` for the API, all in one package. Vitest for tests.
- Model provider: `claude -p --output-format json --system-prompt … --tools ""`, with `CLAUDECODE` removed and the prompt passed on stdin. All calls go through `callModel()` in `server/llm.ts`. Timeout is 180 s.
- TTS: macOS `say` (voice Samantha, falling back to the default voice) writes 16-bit WAV, cached in `.tts-cache/`. The speaking rate maps from the tone. If server TTS fails, the browser's `speechSynthesis` is used.
- Recording: the browser MediaRecorder API. Recordings are kept in memory as object URLs and are not persisted.
- Persistence: app state (book, guidelines, settings, types, questions, plan) is kept in `localStorage`. Earlier versions of r9/r15 are not kept, because no step in the design compares or reverts them.

## Layout, styling and interaction
- A top tab bar: 1 Book & reader → 2 Questions → 3 Plan → 4 Read. Later tabs unlock as state becomes available.
- Setup: a gallery of book cards with the cover scene, a settings form, and a collapsible panel to edit the guidelines and view the types and exemplars.
- Questions: each page (illustration + text) is shown side by side with its questions. Each question card has Edit and Regenerate. Sticky type chips sit at the top; changing them shows an "Update questions to these types" button.
- Plan: two big mode cards, then a table with ask/skip checkboxes, the page each question is asked after, and up/down ordering. A warning with "Rebuild plan" appears when the questions changed after planning.
- Child reading: the pages since the previous question are shown, then a large question card with three big answer buttons and "Say it again". A status shows the tone while the question is spoken. A start tap is required so the browser allows autoplay.
- Look: warm off-white background with an orange accent and rounded cards.
- Content: three original short stories (6 pages each). The illustrations are generated SVG scenes (sky and ground colours plus emoji characters).
- Settings are clamped on the server: age 2–10, 1–10 questions.

## Verification
- `tsc --noEmit`, `vite build` and 6 unit tests pass.
- I called every backend step against the real Claude CLI (select types, generate, modify one, retype, tone, TTS), and all returned valid output.
- I checked that the UI is served and proxies the API. I did **not** click through the UI in a real browser, so microphone recording and audio autoplay are untested beyond type checking.

## Did the design remind me of a published system?
Yes. The structure reminded me of **StoryBuddy** (Zhang et al., CHI 2022), a system where parents and AI create interactive storybook reading experiences for children. As I recall it, it involves:
- question types for comprehension questions, such as character, setting, feeling, action, causal relationship, prediction and vocabulary;
- AI-generated questions that parents can edit or regenerate;
- TTS questions asked to the child during reading;
- a mode with the parent involved and a mode without the parent.

Choices that came from that memory rather than from the design:
- the whole storybook/parent/child domain, and reading human_2 as a child;
- the specific list of question types (r2);
- r14 as a parent-involved vs AI-led mode, and process 8 as the parent voicing the questions;
- questions anchored to the page after which they are asked;
- multiple-choice answers for the child (my own simplification so that r20 can be categorical; I do not recall exactly how the original took answers).

These were my own, not from that memory: r17 as voice tone, the plan editor details, the feedback-free answer loop, the exemplars and guidelines, the stories, and the whole UI. I did not look up the original system.
