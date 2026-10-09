// r1 (artifact formal): editable code with syntax highlighting (textarea over a highlighted <pre>).
import hljs from "highlight.js/lib/common";
import { useMemo, useRef } from "react";
import type { Language } from "../shared/types";

const HLJS_NAME: Partial<Record<Language, string>> = {
  python: "python",
  javascript: "javascript",
  typescript: "typescript",
  java: "java",
  c: "c",
  cpp: "cpp",
  go: "go",
  rust: "rust",
  ruby: "ruby",
};

export function highlight(code: string, lang: Language): string {
  const name = HLJS_NAME[lang];
  try {
    if (name && hljs.getLanguage(name)) return hljs.highlight(code, { language: name, ignoreIllegals: true }).value;
  } catch {
    /* fall through */
  }
  return code.replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[c]!);
}

export function CodeEditor({ value, onChange, language }: { value: string; onChange: (v: string) => void; language: Language }) {
  const preRef = useRef<HTMLPreElement>(null);
  const html = useMemo(() => highlight(value, language) + "\n", [value, language]);
  return (
    <div className="code-editor">
      <pre ref={preRef} className="code-layer hljs" aria-hidden dangerouslySetInnerHTML={{ __html: html }} />
      <textarea
        className="code-layer code-input"
        value={value}
        spellCheck={false}
        placeholder="Paste a program here…"
        onChange={(e) => onChange(e.target.value)}
        onScroll={(e) => {
          if (preRef.current) {
            preRef.current.scrollTop = e.currentTarget.scrollTop;
            preRef.current.scrollLeft = e.currentTarget.scrollLeft;
          }
        }}
        onKeyDown={(e) => {
          if (e.key === "Tab") {
            e.preventDefault();
            const t = e.currentTarget;
            const { selectionStart: s, selectionEnd: en } = t;
            onChange(value.slice(0, s) + "    " + value.slice(en));
            requestAnimationFrame(() => (t.selectionStart = t.selectionEnd = s + 4));
          }
        }}
      />
    </div>
  );
}

/** Read-only highlighted code block (used for r10 parts and r11 snippets). */
export function CodeBlock({ code, language, startLine }: { code: string; language: Language; startLine?: number }) {
  const html = useMemo(() => highlight(code, language), [code, language]);
  return (
    <pre className="code-block hljs" data-start={startLine}>
      <code dangerouslySetInnerHTML={{ __html: html }} />
    </pre>
  );
}
