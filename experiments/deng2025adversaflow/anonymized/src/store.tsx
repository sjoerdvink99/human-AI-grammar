import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import type { AppState, Round } from './types';
import { initialState } from './seed';

const KEY = 'system-x-state-v1';

interface Store {
  state: AppState;
  update: (fn: (s: AppState) => AppState) => void;
  round: Round;
  updateRound: (patch: Partial<Round>) => void;
  reset: () => void;
}

const Ctx = createContext<Store | null>(null);

export function StoreProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AppState>(() => {
    try {
      const raw = localStorage.getItem(KEY);
      if (raw) return JSON.parse(raw) as AppState;
    } catch {
      /* ignore */
    }
    return initialState();
  });
  useEffect(() => {
    localStorage.setItem(KEY, JSON.stringify(state));
  }, [state]);
  const round = state.rounds[state.current];
  const store: Store = {
    state,
    update: (fn) => setState((s) => fn(s)),
    round,
    updateRound: (patch) =>
      setState((s) => ({
        ...s,
        rounds: s.rounds.map((r, i) => (i === s.current ? { ...r, ...patch } : r)),
      })),
    reset: () => setState(initialState()),
  };
  return <Ctx.Provider value={store}>{children}</Ctx.Provider>;
}

export function useStore() {
  const s = useContext(Ctx);
  if (!s) throw new Error('StoreProvider missing');
  return s;
}
