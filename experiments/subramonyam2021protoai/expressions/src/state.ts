import { useEffect, useState } from 'react';

/** useState persisted in localStorage (key prefix "systemx:"). */
export function usePersistent<T>(key: string, initial: T): [T, (v: T | ((p: T) => T)) => void] {
  const [value, setValue] = useState<T>(() => {
    try {
      const raw = localStorage.getItem('systemx:' + key);
      return raw ? (JSON.parse(raw) as T) : initial;
    } catch {
      return initial;
    }
  });
  useEffect(() => {
    localStorage.setItem('systemx:' + key, JSON.stringify(value));
  }, [key, value]);
  return [value, setValue];
}

export function resetAll() {
  Object.keys(localStorage).filter((k) => k.startsWith('systemx:')).forEach((k) => localStorage.removeItem(k));
  location.reload();
}

export const uid = () => Math.random().toString(36).slice(2, 9);
