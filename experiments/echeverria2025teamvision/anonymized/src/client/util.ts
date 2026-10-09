import { useEffect, useRef, useState } from 'react';
import type { DialogueAct } from '../shared/types.ts';

const PALETTE = ['#2563eb', '#db2777', '#059669', '#d97706', '#7c3aed', '#0891b2', '#dc2626', '#4d7c0f'];
export const colorFor = (participants: string[]) => (p: string) => PALETTE[Math.max(0, participants.indexOf(p)) % PALETTE.length];

export const ACT_COLORS: Record<DialogueAct, string> = {
  question: '#f59e0b',
  instruction: '#ef4444',
  information: '#3b82f6',
  acknowledgement: '#10b981',
  social: '#a855f7',
  other: '#94a3b8',
};

export const fmtTime = (t: number) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;

export function useWidth<T extends HTMLElement>(): [React.RefObject<T | null>, number] {
  const ref = useRef<T>(null);
  const [w, setW] = useState(600);
  useEffect(() => {
    if (!ref.current) return;
    const ro = new ResizeObserver((e) => setW(Math.max(200, e[0].contentRect.width)));
    ro.observe(ref.current);
    return () => ro.disconnect();
  }, []);
  return [ref, w];
}

export const uid = () => Math.random().toString(36).slice(2, 9);
