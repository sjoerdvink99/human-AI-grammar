import { useState } from "react";
import type { Dataset, Doc } from "../lib/types";
import { keywordMatch } from "../lib/keyword";
import { ResultsTable } from "./ResultsTable";

/** Process 4: r14 keyword query -> r15 matches -> r16 table. */
export function KeywordTab({ dataset, docs, metaColumns }: { dataset: Dataset; docs: Doc[]; metaColumns: string[] }) {
  const [input, setInput] = useState("");
  const [query, setQuery] = useState<string | null>(null);
  const matches = query ? keywordMatch(query, docs) : [];
  return (
    <div className="stack">
      <section className="card">
        <h3>Keyword search</h3>
        <form
          className="row"
          onSubmit={(e) => {
            e.preventDefault();
            setQuery(input.trim() || null);
          }}
        >
          <input className="grow" placeholder='Words (all must match) or "exact phrase" (r14)' value={input} onChange={(e) => setInput(e.target.value)} />
          <button type="submit">Find</button>
        </form>
      </section>
      {query && (
        <section className="card">
          <ResultsTable title={`Rows containing ${query} (r16)`} items={matches} dataset={dataset} metaColumns={metaColumns} highlight={query} csvName="keyword-results.csv" />
        </section>
      )}
    </div>
  );
}
