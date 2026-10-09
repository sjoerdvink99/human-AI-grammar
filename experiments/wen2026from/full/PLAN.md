# PLAN — System X (personalised VR sanctuary)

The design is in `design.json`. It has no references and no images. The repository was empty, so I picked a minimal stack:

- **Backend:** Node 20, Express and TypeScript (run with `tsx`). Every model step goes through one function, `callModel()` in `server/provider.ts`. That function runs `claude -p --output-format json --json-schema …` with `CLAUDECODE` removed from the environment.
- **Frontend:** Vite and vanilla TypeScript, with three.js and WebXR for the VR engine (`tool_1`). There is no UI framework.
- **One server:** Express hosts Vite in middleware mode during development and serves `dist/` in production.

## Representations

| id | type | contents | file |
|---|---|---|---|
| support_need | `string` | the user's stated need for emotional support | `src/state.ts` (`SanctuaryState.support_need`) |
| environment_question | `string` | the Manager's question about surroundings | `src/state.ts` |
| environment_preference | `string` | the user's answer | `src/state.ts` |
| sound_question | `string` | the Manager's question about ambient sound | `src/state.ts` |
| sound_preference | `string` | the user's answer | `src/state.ts` |
| companion_question | `string` | the Manager's question about the companion | `src/state.ts` |
| companion_preference | `string` | the user's answer | `src/state.ts` |
| scene_spec | `SceneSpec` record (validated JSON) | the combined structured scene specification | `shared/types.ts` |
| skybox_prompt | `string` | the text-to-image prompt for the 360° panorama | `shared/types.ts` |
| sound_prompt | `SoundPrompt` record | the structured soundscape prompt (mood, layers, intensity) | `shared/types.ts` |
| companion_choice | `CompanionId` (enum over the predefined roster) | the chosen predefined character | `shared/companions.ts` |
| skybox_hdr | SVG string (2:1 equirectangular panorama) | the generated panorama | `shared/types.ts` |
| skybox_cubemap | `THREE.WebGLCubeRenderTarget` | the panorama converted to a cubemap | `src/vr/sanctuary.ts` |
| soundscape | WAV clip (URL) + `SynthRecipe` | the generated ambient clip | `server/soundSynth.ts` |
| soundwave | `AudioBuffer` in a looping `THREE.Audio` | the clip imported as a scene audio asset | `src/vr/sanctuary.ts` |
| vr_sanctuary | `VRSanctuary` object (three.js scene + spec + companion) | the assembled scene | `src/vr/sanctuary.ts` |
| utterance | speech → transcript (Web Speech API; typed text as a fallback) | what the user says | `src/converse.ts` |
| reply | text spoken by `speechSynthesis` | the companion's spoken response | `src/converse.ts` |

## Transformations (process order)

| # | actor/op | function | file |
|---|---|---|---|
| P1.1 | model_1 generate~ → environment_question | `askEnvironmentQuestion` | `server/steps.ts` |
| P1.2 | human specify → environment_preference | chat input | `src/main.ts` |
| P1.3 | model_1 generate~ → sound_question | `askSoundQuestion` | `server/steps.ts` |
| P1.4 | human specify → sound_preference | chat input | `src/main.ts` |
| P1.5 | model_1 generate~ → companion_question | `askCompanionQuestion` | `server/steps.ts` |
| P1.6 | human specify → companion_preference | chat input | `src/main.ts` |
| P1.7 | model_1 compose~ → scene_spec | `composeSceneSpec` | `server/steps.ts` |
| P1.8 | model_2 expand~ → skybox_prompt | `expandSkyboxPrompt` | `server/steps.ts` |
| P1.9 | model_3 expand~ → sound_prompt | `expandSoundPrompt` | `server/steps.ts` |
| P1.10 | model_4 select → companion_choice | `selectCompanion` (enum-validated) | `server/steps.ts` |
| P1.11 | model_5 generate~ → skybox_hdr | `generateSkybox` (SVG panorama, sanitised) | `server/steps.ts`, `server/svgSanitize.ts` |
| P1.12 | tool_1 translate → skybox_cubemap | `translateSkyboxToCubemap` | `src/vr/sanctuary.ts` |
| P1.13 | model_6 generate~ → soundscape | `generateSoundscape` (model writes a synthesis recipe, renderer writes a WAV) | `server/steps.ts`, `server/soundSynth.ts` |
| P1.14 | tool_1 translate → soundwave | `translateSoundscapeToSoundwave` | `src/vr/sanctuary.ts` |
| P1.15 | tool_1 compose → vr_sanctuary | `composeSanctuary` | `src/vr/sanctuary.ts` |
| P2.1 | tool_2 generate → reply | `/api/converse` → `converse()` + browser TTS | `server/steps.ts`, `src/converse.ts` |
| P2.2 | human specify → utterance (loop) | controller trigger / hold-to-talk | `src/converse.ts` |

## Images
The design has no images.

## Open choices and the defaults I took
- **Model provider:** the Claude Code CLI behind `callModel()`. The model alias comes from `CLAUDE_MODEL` and defaults to `sonnet`.
- **Text-to-image (model_5):** there is no image model, so the language model writes an equirectangular SVG panorama. The browser rasterises it and three.js converts it to a cubemap.
- **Sound generation (model_6):** there is no audio model, so the language model writes a procedural synthesis recipe (noise beds, drones, chirps, drops, chimes). A deterministic server renderer turns the recipe into a seamless 24 s loop WAV.
- **Conversational service (tool_2):** browser speech recognition, then `callModel()` with the companion persona and scene context, then browser `speechSynthesis`.
- **Companions:** six predefined characters, drawn as procedural three.js humanoids. No realistic human assets are available.
- **Persistence:** in memory only. Generated WAVs are kept in server memory for the session.
- **Layout:** the left column holds the chat with the Companion Manager. The right column holds pipeline cards that show each step's output. "Enter sanctuary" opens a full-screen three.js view with a VR button.
