import { useSyncExternalStore } from 'react';
import { store, type AppState } from './store';

export function useAppState(): AppState {
  return useSyncExternalStore(store.subscribe, store.getState, store.getState);
}

export { store };
