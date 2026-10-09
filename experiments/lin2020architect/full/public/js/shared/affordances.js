// tool_2 match — predefined affordance-to-proxy matching component.
import { CLASS_AFFORDANCES } from './library.js';

/**
 * object_class_1 + proxy_library_1 -> proxy_recommendations_1
 * Returns proxies whose affordances overlap the physical object's affordances,
 * best match first (Jaccard overlap, then name). Only interactable proxies are recommended.
 */
export function matchProxies(objectClass, library) {
  const wanted = CLASS_AFFORDANCES[objectClass];
  if (!wanted) return [];
  const scored = [];
  for (const proxy of library) {
    if (proxy.category !== 'interactable') continue;
    const shared = proxy.affordances.filter((a) => wanted.includes(a));
    if (!shared.length) continue;
    const union = new Set([...wanted, ...proxy.affordances]).size;
    scored.push({ proxy, shared, score: shared.length / union });
  }
  scored.sort((a, b) => b.score - a.score || a.proxy.name.localeCompare(b.proxy.name));
  return scored;
}
