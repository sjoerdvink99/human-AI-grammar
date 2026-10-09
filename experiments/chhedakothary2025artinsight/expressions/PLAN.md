# PLAN — System X (artwork description studio)

The design has no goal, description, representation notes, references, or images, so every
interpretation below is mine. **Interpretation:** a person (human_1, the *describer*, e.g. an
artist or curator) uploads a photo of an artwork and a short prompt. A model writes a title, an
objective *descriptive* description, an interpretive *creative* description, and a list of
questions about the work. The describer picks which description style to use. They can also ask a
second person (human_2, the *recorder*, e.g. the artist or a guide) to record an audio comment of a
chosen kind. A tool turns that recording into a transcript. Then the describer decides whether to
use the recording, and if they do, the model revises the descriptions and questions to include what
the transcript says.

## Stack (empty repo → minimal stack, my default)
- Backend: Node 20 + Express + TypeScript (run with `tsx`), JSON file persistence in `data/`.
- Frontend: Vite + React + TypeScript, plain CSS.
- Model: `claude -p --output-format json` started with `CLAUDECODE` removed, wrapped in one function
  `callModel()` in `server/model.ts`, so the provider can be swapped. The artwork image goes to the
  CLI as a file path, and the CLI is allowed only the `Read` tool.
- Transcription tool: local Whisper (`@xenova/transformers`, `Xenova/whisper-tiny.en`) running in
  Node. The browser decodes the recording into 16 kHz mono PCM. The tool is deterministic (greedy
  decoding), with no generative sampling.
- Tests: vitest for the validation and parsing code.

## Representations
| id | type | contents | file |
|---|---|---|---|
| artwork_photo | `ArtworkPhoto {path,url,mime}` | uploaded image of the artwork | shared/types.ts |
| artwork_prompt | `string` | the describer's instruction (audience, focus, tone) | shared/types.ts |
| title | `string` | short title the model proposes | shared/types.ts |
| descriptive_description | `Versioned<string>` | objective visual description (alt-text style) | shared/types.ts |
| creative_description | `Versioned<string>` | interpretive, evocative description | shared/types.ts |
| questions | `Versioned<string[]>` | 3–6 questions about the work | shared/types.ts |
| description_style | `'descriptive' \| 'creative'` | the describer's chosen style | shared/types.ts |
| recording_request | `'intent' \| 'technique' \| 'story' \| 'feelings'` | kind of recording asked of the recorder | shared/types.ts |
| audio_recording | `AudioRecording {path,url,durationSec}` | WAV recorded by human_2 | shared/types.ts |
| transcript | `string` | Whisper text of the recording | shared/types.ts |
| use_recording | `'use' \| 'ignore'` | whether to fold the recording into the descriptions | shared/types.ts |

Versions `_1`/`_2` are kept as `history` arrays, so the describer can compare the original and
revised text.

## Transformations
| process | actor op | function / component | file |
|---|---|---|---|
| P1 | model generate~ | `generateDescriptions()` → POST /api/artworks/:id/generate; `GeneratePanel` | server/steps.ts, web/src/components/GeneratePanel.tsx |
| P2 | human_1 select | `StyleSelector` (two description cards, pick one) → PUT /style | web/src/components/StyleSelector.tsx |
| P3 | human_1 specify | `RecordingRequestForm` (category buttons) → POST /recording-request | web/src/components/RecordingRequestForm.tsx |
| P3 | human_2 generate | `RecorderPage` (/#/record/:id, mic recorder) → POST /recording | web/src/components/RecorderPage.tsx |
| P3 | tool translate | `transcribe()` (Whisper) → runs on upload | server/transcribe.ts |
| P4 | human_1 select | `UseRecordingToggle` (Use / Ignore) | web/src/components/UseRecordingPanel.tsx |
| P4 | model modify~ | `reviseWithTranscript()` → POST /revise | server/steps.ts |

Connections: P1's outputs feed P2 and P4. P3 needs only the photo. After P4 the photo can go back
to P1 (generate again) or P3 (record again), and both are offered as controls.

## Images
None in the design.

## Open choices (defaults taken)
- Persistence: a JSON file for each artwork in `data/`, with uploads stored on disk.
- Layout: two columns. The photo and prompt sit on the left. The outputs (title, description cards,
  questions) sit on the right, with the recording and revision panels below.
- human_2 works on a separate recorder page that opens from a link (it can be the same browser).
- When `use_recording = ignore`, the revise step does not run and the `_1` versions stay.
