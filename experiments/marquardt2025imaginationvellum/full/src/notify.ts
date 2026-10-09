import { create } from 'zustand';

export interface Toast {
  id: number;
  text: string;
  kind: 'error' | 'info';
}
export const useToasts = create<{ toasts: Toast[] }>(() => ({ toasts: [] }));
let n = 0;
export function notify(text: string, kind: Toast['kind'] = 'error') {
  const id = ++n;
  useToasts.setState((s) => ({ toasts: [...s.toasts, { id, text, kind }] }));
  setTimeout(() => useToasts.setState((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })), kind === 'error' ? 6000 : 3000);
}
