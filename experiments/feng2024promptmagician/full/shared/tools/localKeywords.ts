import { groupKeywords, type Idf } from "./tfidf";
import { promptContains } from "./keywords";

/**
 * [tool compose] selected_images* -> local_keywords* + keyword_image_relationships
 */
export function localKeywords(items: { id: string; prompt: string }[], idf: Idf, top = 15) {
  const kws = groupKeywords(items.map((i) => i.prompt), idf, top, () => 1, 1);
  const max = kws[0]?.importance || 1;
  const keywords = kws.map((k) => ({ ...k, importance: k.importance / max }));
  // keyword_image_relationships: tabular, rows = keywords, columns = images
  const relationships = keywords.map((k) => ({
    keyword: k.keyword,
    imageIds: items.filter((i) => promptContains(i.prompt, k.keyword)).map((i) => i.id),
  }));
  return { keywords, relationships };
}
