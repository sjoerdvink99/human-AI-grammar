export const uid = () => Math.random().toString(36).slice(2, 10);
export const uniq = <T,>(xs: T[]) => [...new Set(xs)];
