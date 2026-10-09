// Process 6, [tool_1 translate]: edit_request -> edit_rule (a tool_4 transformation).
import type { EditRequest, Rule } from '../types';

export function editRequestToRule(req: EditRequest): Rule {
  const { target, property, value } = req;
  if (property === 'visible') return { specifier: target, action: value ? 'add' : 'remove' };
  if (target === 'axes' && property === 'transpose') return { specifier: 'axes', action: 'transpose' };
  if (target === 'data' && property === 'topN') return { specifier: 'data', action: 'filter', option: { topN: value } };
  if (target.startsWith('annotation') && property === 'offset') {
    const { dx, dy } = value as { dx: number; dy: number };
    return { specifier: target, action: 'reposition', option: { dx: Math.round(dx), dy: Math.round(dy) } };
  }
  if (target === 'subtitle') return { specifier: 'subtitle', action: 'modify', option: { text: value } };
  return { specifier: target, action: 'modify', option: { [property]: value } };
}
