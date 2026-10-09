import { readFileSync } from 'node:fs';

export function loadCodebook(path) {
  return JSON.parse(readFileSync(path, 'utf8'));
}

/** P2 [tool extract]: codebook_1 + code_1 -> code_definition_1 + code_example_1 */
export function extractCode(codebook, codeId) {
  const theme = codebook.find((t) => t.id === codeId);
  if (!theme) return null;
  return { code: theme.id, name: theme.name, code_definition: theme.definition, code_example: theme.example };
}
