/**
 * tool_1 extract: answers + category_memberships -> category_names.
 * The name of a category is its most frequent answer (case-insensitive); ties go to the shorter answer.
 * Also returns the top answers per category for display.
 */
export function nameCategories(answers: string[], memberships: number[]) {
  const k = memberships.length ? Math.max(...memberships) + 1 : 0;
  const names: string[] = [];
  const topAnswers: string[][] = [];
  for (let c = 0; c < k; c++) {
    const counts = new Map<string, { label: string; n: number }>();
    answers.forEach((a, i) => {
      if (memberships[i] !== c) return;
      const key = a.toLowerCase().trim();
      const e = counts.get(key) ?? { label: a.trim(), n: 0 };
      e.n++;
      counts.set(key, e);
    });
    const sorted = [...counts.values()].sort((a, b) => b.n - a.n || a.label.length - b.label.length);
    topAnswers.push(sorted.slice(0, 5).map((e) => (e.n > 1 ? `${e.label} (${e.n})` : e.label)));
    let name = sorted[0]?.label ?? `category ${c + 1}`;
    if (names.includes(name)) name = `${name} (${c + 1})`;
    names.push(name);
  }
  return { names, topAnswers };
}
