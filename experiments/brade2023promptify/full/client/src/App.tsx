import { useCallback, useEffect, useReducer, useState } from 'react';
import { api } from './api';
import { initialState, reducer, visibleImages, type State } from './store';
import { PromptPanel } from './components/PromptPanel';
import { Canvas } from './components/Canvas';
import { Inspector } from './components/Inspector';
import { PromptHistory } from './components/PromptHistory';

export type Actions = ReturnType<typeof useActions>;

function useActions(state: State, dispatch: React.Dispatch<Parameters<typeof reducer>[1]>) {
  const run = useCallback(
    async (key: string, fn: () => Promise<void>) => {
      dispatch({ type: 'busy', key, value: true });
      dispatch({ type: 'error', error: null });
      try {
        await fn();
      } catch (e) {
        dispatch({ type: 'error', error: (e as Error).message });
      } finally {
        dispatch({ type: 'busy', key, value: false });
      }
    },
    [dispatch],
  );

  return {
    dispatch,
    // Process 1
    extendSubject: () =>
      run('subject', async () => {
        const r = await api.extendSubject(state.atomicSubject);
        dispatch({ type: 'subjectSuggestions', ...r, instruction: state.atomicSubject, reset: true });
      }),
    // Process 2
    steerSubject: () =>
      run('steer', async () => {
        const r = await api.steerSubject(state.subjectHistory, state.steeringInstruction);
        dispatch({ type: 'subjectSuggestions', ...r, instruction: state.steeringInstruction, reset: false });
      }),
    // Process 5
    extendStyle: () =>
      run('style', async () => {
        const r = await api.extendStyle(state.subjectSuggestions, state.atomicStyle);
        dispatch({ type: 'styledPrompts', ...r });
      }),
    // Process 8: model_3 generate
    generate: () =>
      run('generate', async () => {
        const r = await api.generate(state.imagePrompt, state.negativePrompt, state.generationSettings);
        dispatch({ type: 'addImages', images: r.images });
        dispatch({
          type: 'set',
          patch: { generationSettings: { ...state.generationSettings, seed: state.generationSettings.seed + state.generationSettings.batchSize } },
        });
        if (r.errors.length) dispatch({ type: 'error', error: `${r.errors.length} image(s) failed: ${r.errors[0]}` });
      }),
    // Process 8: human select image -> model_5 caption -> model_4 match
    inspect: (id: string) => {
      dispatch({ type: 'inspect', id });
      if (state.imageModifiers[id]) return;
      run(`mods:${id}`, async () => {
        const value = await api.imageModifiers(id, state.imagePrompt);
        dispatch({ type: 'imageModifiers', id, value });
      });
    },
    // Process 8 / 14: model_1 modify (integrate modifier)
    integrate: (modifier: string) =>
      run('integrate', async () => {
        const r = await api.integrate(state.imagePrompt, modifier);
        dispatch({ type: 'setImagePrompt', imagePrompt: r.imagePrompt, keepVersion: true });
      }),
    // Process 9
    positionBySimilarity: () =>
      run('layout', async () => {
        const ids = state.images.map((i) => i.id);
        const imageLayout = await api.layout(ids);
        dispatch({ type: 'set', patch: { imageLayout, layoutMode: 'similarity', scale: 1, clusterMemberships: null, clusterModifiers: null } });
      }),
    // Process 10
    cluster: (k?: number) =>
      run('cluster', async () => {
        const vis = new Set(visibleImages(state).map((i) => i.id));
        const layout = Object.fromEntries(
          Object.entries(state.imageLayout)
            .filter(([id]) => vis.has(id))
            .map(([id, p]) => [id, { x: p.x * state.scale, y: p.y * state.scale }]),
        );
        const clusterMemberships = await api.cluster(layout, k);
        dispatch({ type: 'set', patch: { clusterMemberships, clusterModifiers: null } });
      }),
    // Process 13
    extractClusterModifiers: () =>
      run('clusterMods', async () => {
        if (!state.clusterMemberships) return;
        const clusterModifiers = await api.clusterModifiers(state.clusterMemberships);
        dispatch({ type: 'set', patch: { clusterModifiers } });
      }),
    // Process 17
    removeUnwanted: () =>
      run('remove', async () => {
        if (!state.unwantedImages.length) return;
        const images = await api.remove(state.unwantedImages);
        dispatch({ type: 'removeImages', images });
      }),
  };
}

export default function App() {
  const [state, dispatch] = useReducer(reducer, initialState);
  const actions = useActions(state, dispatch);
  const [corpus, setCorpus] = useState<string>('preparing retrieval corpus…');

  useEffect(() => {
    api
      .corpus()
      .then((c) => setCorpus(`${c.communityPrompts.toLocaleString()} community prompts · ${c.modifiers} modifiers`))
      .catch(() => setCorpus('corpus unavailable'));
    api.images().then((images) => images.length && dispatch({ type: 'addImages', images }));
  }, []);

  return (
    <div className="app">
      <header>
        <h1>System X</h1>
        <span className="muted">prompt construction · generation · organisation · refinement</span>
        <span className="spacer" />
        <span className="muted small">{corpus}</span>
      </header>
      {state.error && (
        <div className="error" onClick={() => dispatch({ type: 'error', error: null })}>
          {state.error} <span className="small">(click to dismiss)</span>
        </div>
      )}
      <main>
        <PromptPanel state={state} actions={actions} />
        <Canvas state={state} actions={actions} />
        <aside className="right">
          <Inspector state={state} actions={actions} />
          <PromptHistory state={state} actions={actions} />
        </aside>
      </main>
    </div>
  );
}
