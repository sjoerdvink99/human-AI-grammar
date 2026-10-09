import { createContext, useContext } from 'react';
import type { SelectedConfiguration } from './types';

export interface AppCtx {
  run: (id: string) => Promise<void>;
  inspect: (id: string) => void;
  selectConfiguration: (c: SelectedConfiguration) => void;
  models: string[];
}
export const AppContext = createContext<AppCtx>(null as unknown as AppCtx);
export const useApp = () => useContext(AppContext);
