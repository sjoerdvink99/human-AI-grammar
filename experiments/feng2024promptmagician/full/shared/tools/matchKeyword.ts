import { promptContains } from "./keywords";

/** [tool match] inspected_keyword + retrieved_results* + generated_images* -> matching_images* */
export function matchKeyword(keyword: string, items: { id: string; prompt: string }[]): string[] {
  return items.filter((i) => promptContains(i.prompt, keyword)).map((i) => i.id);
}
