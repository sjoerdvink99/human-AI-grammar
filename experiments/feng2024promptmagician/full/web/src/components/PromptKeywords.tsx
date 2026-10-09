import type { BrowserItem } from "../../../shared/types";

/**
 * Prompt Keywords Panel: local_keywords_1 (with importance), keyword_image_relationships_1
 * matrix, keyword selection (chosen_keywords_1 / context_keywords_1), and "add to prompt".
 */
export function PromptKeywords({ keywords, relationships, items, checked, setChecked, onAddToPrompt }: {
  keywords: { keyword: string; importance: number }[];
  relationships: { keyword: string; imageIds: string[] }[];
  items: BrowserItem[];
  checked: string[];
  setChecked: (k: string[]) => void;
  onAddToPrompt: () => void;
}) {
  if (!items.length) return null;
  const toggle = (k: string) => setChecked(checked.includes(k) ? checked.filter((x) => x !== k) : [...checked, k]);
  return (
    <section className="panel">
      <h2>Prompt keywords</h2>
      <p className="hint">Tick keywords to highlight them in the prompts above, then add them to your prompt.</p>
      <table className="kwmatrix">
        <thead>
          <tr>
            <th />
            <th>importance</th>
            {items.map((i) => (
              <th key={i.id} className="thumbcol"><img src={i.url} alt="" title={i.prompt} className={i.kind} /></th>
            ))}
          </tr>
        </thead>
        <tbody>
          {keywords.map((k, r) => (
            <tr key={k.keyword} className={checked.includes(k.keyword) ? "checked" : ""}>
              <td>
                <label><input type="checkbox" checked={checked.includes(k.keyword)} onChange={() => toggle(k.keyword)} /> {k.keyword}</label>
              </td>
              <td><div className="bar" style={{ width: `${Math.round(k.importance * 60)}px` }} /></td>
              {items.map((i) => (
                <td key={i.id} className="cell">{relationships[r].imageIds.includes(i.id) ? "●" : ""}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      {!keywords.length && <p className="hint">No recurring keywords among the selected prompts.</p>}
      <button disabled={!checked.length} onClick={onAddToPrompt}>Add {checked.length || ""} keyword{checked.length === 1 ? "" : "s"} to prompt</button>
    </section>
  );
}
