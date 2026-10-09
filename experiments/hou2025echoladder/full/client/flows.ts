// The design's processes 2, 4, 5, 6 and 8 as UI-agnostic functions, called from both the desktop UI and VR panels.
import { ASSET_BY_ID } from '../shared/assets';
import type { ActionsResponse, SuggestResponse } from '../shared/types';
import type { SceneManager } from './scene';
import { api, emit, latestActions, store, toast, type Round, type WidgetItem } from './store';
import { isRecording, startRecording, stopRecording } from './voice';

let scene: SceneManager;
let nextRound = 1;
export function initFlows(s: SceneManager) {
  scene = s;
}

// ---------------- Process 2: Generate Scene Modification Suggestions

/** voice_request: push-to-talk toggle. On stop, [model_2 translate] then continues the process. */
export async function toggleRecording() {
  try {
    if (!isRecording()) {
      await startRecording();
      store.voice = { state: 'recording', error: '' };
      emit();
      return;
    }
    store.voice = { state: 'transcribing', error: '' };
    emit();
    const samples = await stopRecording();
    const { request } = await api<{ request: string }>('/api/transcribe', undefined, samples.buffer as ArrayBuffer);
    store.voice = { state: 'idle', error: '' };
    store.request = request;
    emit();
    if (!request) return toast('No speech recognised — try again');
    await submitRequest(request);
  } catch (e) {
    store.voice = { state: 'idle', error: (e as Error).message };
    emit();
  }
}

/** request -> [tool translate] scene_view -> [tool extract] object_parameters -> [model_1 generate]~ suggestions
 *  -> [tool translate] suggestion_widgets -> [model_1 translate]~ actions (with process 3 for add actions). */
export async function submitRequest(request: string) {
  request = request.trim();
  if (!request) return;
  const sceneView = scene.renderTopView();
  const objectParameters = scene.extractObjectParameters();
  const round: Round = { id: nextRound++, request, sceneViewUrl: sceneView, status: 'generating', items: [] };
  store.rounds.unshift(round);
  emit();
  try {
    const res = await api<SuggestResponse>('/api/suggest', { request, sceneView, objectParameters, room: scene.state.room });
    round.sceneViewId = res.sceneViewId;
    round.items = res.suggestions.map((s) => ({ suggestion: s, status: 'translating', actionVersions: [], warnings: [], applied: null, notes: [] }));
    round.status = 'ready';
    emit();
    await Promise.all(
      round.items.map(async (item) => {
        try {
          const r = await api<ActionsResponse>('/api/actions', {
            suggestion: item.suggestion,
            sceneViewId: res.sceneViewId,
            objectParameters,
            room: scene.state.room,
          });
          item.actionVersions.push(r.actions);
          item.warnings = r.warnings;
          item.status = 'ready';
        } catch (e) {
          item.status = 'error';
          item.error = (e as Error).message;
        }
        emit();
      }),
    );
  } catch (e) {
    round.status = 'error';
    round.error = (e as Error).message;
    emit();
  }
}

/** Retry translating a suggestion whose action generation failed (same inputs as process 2). */
export async function retryActions(round: Round, item: WidgetItem) {
  item.status = 'translating';
  item.error = undefined;
  emit();
  try {
    const r = await api<ActionsResponse>('/api/actions', {
      suggestion: item.suggestion,
      sceneViewId: round.sceneViewId,
      objectParameters: scene.extractObjectParameters(),
      room: scene.state.room,
    });
    item.actionVersions.push(r.actions);
    item.warnings = r.warnings;
    item.status = 'ready';
  } catch (e) {
    item.status = 'error';
    item.error = (e as Error).message;
  }
  emit();
}

// ---------------- Process 4 / 6: Apply and Undo (selecting the widget toggles)

/** [human select] suggestion_widget -> selected_suggestion | undo_target, then [tool execute]. */
export function toggleSuggestion(item: WidgetItem) {
  if (item.status !== 'ready') return;
  if (item.applied) {
    // Process 6: undo_target -> scene_2
    item.notes = scene.undo(item.applied);
    item.applied = null;
    if (item.notes.length) toast(`Undo kept later changes: ${item.notes.join('; ')}`);
  } else {
    // Process 4: selected_suggestion -> scene_1 (loop)
    const actions = latestActions(item);
    if (!actions) return;
    item.applied = scene.execute(actions);
    item.notes = item.applied.skipped;
    if (item.applied.skipped.length) toast(`Skipped: ${item.applied.skipped.join('; ')}`);
  }
  emit();
}

// ---------------- Process 5: Regenerate Suggestion Actions

/** [human select] Regenerate -> regenerate_target -> scene_view_2 + object_parameters_2 -> [model_1 translate]~ actions_2. */
export async function regenerate(item: WidgetItem) {
  if (item.status === 'translating' || item.status === 'regenerating') return;
  if (item.applied) {
    // the user is dissatisfied with the applied result: revert it so the new actions start from the scene without it
    scene.undo(item.applied);
    item.applied = null;
  }
  item.status = 'regenerating';
  item.error = undefined;
  emit();
  try {
    const r = await api<ActionsResponse>('/api/regenerate', {
      suggestion: item.suggestion,
      sceneView: scene.renderTopView(),
      objectParameters: scene.extractObjectParameters(),
      room: scene.state.room,
      previousActions: latestActions(item) ?? [],
    });
    item.actionVersions.push(r.actions);
    item.warnings = r.warnings;
    item.status = 'ready';
  } catch (e) {
    item.status = item.actionVersions.length ? 'ready' : 'error';
    item.error = (e as Error).message;
  }
  emit();
}

// ---------------- Process 8: Manually Add Scene Objects

export function assetName(assetId: string) {
  return store.labels.find((l) => l.assetId === assetId)?.name ?? `object ${assetId}`;
}

/** manual_asset_choice -> [tool execute] -> scene_4. Placed at `at` or a free-ish spot near the room centre. */
export function addFromLibrary(assetId: string, at?: [number, number, number]) {
  if (!ASSET_BY_ID.has(assetId)) return;
  const pos = at ?? [Math.round((Math.random() - 0.5) * 20) / 10, 0, Math.round((Math.random() - 0.5) * 20) / 10];
  const id = scene.addAsset(assetId, assetName(assetId), pos);
  store.selectedObjectId = id;
  emit();
  return id;
}
