// Process 1: (r1 code) -> [tool_1 match] -> r2 -> [tool_2 extract] -> r3 -> [tool_3 assign] -> r4
import type { CodeMetrics, ComplexityTier, Language } from "../types";

interface Signature {
  lang: Language;
  patterns: [RegExp, number][];
}

const SIGNATURES: Signature[] = [
  {
    lang: "python",
    patterns: [
      [/^\s*def \w+\(.*\)\s*(->\s*[\w\[\], ]+)?:\s*$/m, 3],
      [/^\s*(el)?if .+:\s*$/m, 2],
      [/^\s*(from \w[\w.]* )?import \w+/m, 1],
      [/^\s*for \w+(, ?\w+)* in .+:\s*$/m, 2],
      [/\bself\b/, 1],
      [/\bprint\(/, 1],
      [/\b(None|True|False)\b/, 1],
    ],
  },
  {
    lang: "typescript",
    patterns: [
      [/:\s*(string|number|boolean|void|any|unknown)\b/, 3],
      [/\binterface \w+\s*{/, 3],
      [/\btype \w+\s*=/, 2],
      [/\b(const|let) \w+/, 1],
      [/=>/, 1],
    ],
  },
  {
    lang: "javascript",
    patterns: [
      [/\bfunction\s*\w*\s*\(/, 2],
      [/\b(const|let|var) \w+\s*=/, 2],
      [/=>/, 1],
      [/console\.log\(/, 2],
      [/\brequire\(|module\.exports/, 2],
    ],
  },
  {
    lang: "java",
    patterns: [
      [/\bpublic (static )?(class|void|int|String)\b/, 3],
      [/System\.out\.println/, 3],
      [/\bprivate \w+ \w+;/, 2],
      [/\bimport java\./, 3],
    ],
  },
  {
    lang: "cpp",
    patterns: [
      [/#include <(iostream|vector|string|map)>/, 3],
      [/\bstd::/, 3],
      [/\bcout\s*<</, 2],
      [/\btemplate\s*</, 2],
    ],
  },
  {
    lang: "c",
    patterns: [
      [/#include <(stdio|stdlib|string)\.h>/, 3],
      [/\bprintf\(/, 2],
      [/\bint main\s*\(/, 1],
      [/\bmalloc\(/, 2],
    ],
  },
  {
    lang: "go",
    patterns: [
      [/^package \w+/m, 3],
      [/\bfunc (\(\w+ \*?\w+\) )?\w+\(/, 3],
      [/:=/, 2],
      [/\bfmt\./, 2],
    ],
  },
  {
    lang: "rust",
    patterns: [
      [/\bfn \w+\s*(<.*>)?\(/, 3],
      [/\blet mut\b/, 3],
      [/println!\(/, 3],
      [/\bimpl\b|\bmatch\b.*{/, 1],
    ],
  },
  {
    lang: "ruby",
    patterns: [
      [/^\s*def \w+[?!]?(\(.*\))?\s*$/m, 2],
      [/^\s*end\s*$/m, 2],
      [/\bputs\b/, 2],
      [/\.each do \|/, 3],
    ],
  },
];

/** [tool_1 match]: match the code against language signatures. */
export function matchLanguage(code: string): Language {
  if (!code.trim()) return "unknown";
  let best: Language = "unknown";
  let bestScore = 0;
  for (const sig of SIGNATURES) {
    let s = 0;
    for (const [re, w] of sig.patterns) if (re.test(code)) s += w;
    if (s > bestScore) {
      bestScore = s;
      best = sig.lang;
    }
  }
  return bestScore >= 2 ? best : "unknown";
}

const FUNCTION_RE: Record<Language, RegExp> = {
  python: /^\s*(async\s+)?def \w+/gm,
  javascript: /\bfunction\b|\b\w+\s*=\s*(async\s*)?\([^)]*\)\s*=>/g,
  typescript: /\bfunction\b|\b\w+\s*=\s*(async\s*)?\([^)]*\)\s*(:\s*[\w<>[\]]+\s*)?=>/g,
  java: /^\s*(public|private|protected|static|\s)+[\w<>\[\]]+\s+\w+\s*\([^)]*\)\s*(throws [\w, ]+)?\s*{/gm,
  c: /^\s*[\w\*]+\s+\**\w+\s*\([^;]*\)\s*{/gm,
  cpp: /^\s*[\w:<>\*&]+\s+[\w:]+\s*\([^;]*\)\s*(const)?\s*{/gm,
  go: /\bfunc\b/g,
  rust: /\bfn \w+/g,
  ruby: /^\s*def \w+/gm,
  unknown: /\b(def|function|func|fn)\b/g,
};

function stripCommentsAndStrings(code: string, lang: Language): string {
  let s = code.replace(/"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|`(?:\\.|[^`\\])*`/g, '""');
  if (lang === "python" || lang === "ruby") s = s.replace(/#.*$/gm, "");
  else s = s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
  return s;
}

function count(s: string, re: RegExp): number {
  return (s.match(re) ?? []).length;
}

/** [tool_2 extract]: extract numeric code metrics. */
export function extractMetrics(code: string, lang: Language): CodeMetrics {
  const lines = code.length ? code.split("\n").length : 0;
  const clean = stripCommentsAndStrings(code, lang);
  const codeLines = clean.split("\n").filter((l) => l.trim().length > 0).length;
  const functions = count(clean, new RegExp(FUNCTION_RE[lang].source, FUNCTION_RE[lang].flags));
  const branches =
    count(clean, /\b(if|elif|else if|case|when|catch|except|rescue)\b/g) +
    count(clean, /\?[^?:\n]*:/g) +
    count(clean, /&&|\|\||\band\b|\bor\b/g);
  const loops = count(clean, /\b(for|while|loop|until)\b|\.each\b|\.forEach\(|\.map\(/g);

  // nesting: indentation for python/ruby, brace depth for others
  let maxNesting = 0;
  if (lang === "python" || lang === "ruby") {
    const indents = clean
      .split("\n")
      .filter((l) => l.trim())
      .map((l) => l.replace(/\t/g, "    ").match(/^ */)![0].length);
    const unit = Math.min(...indents.filter((n) => n > 0), 4) || 4;
    maxNesting = indents.length ? Math.round(Math.max(...indents) / unit) : 0;
  } else {
    let d = 0;
    for (const ch of clean) {
      if (ch === "{") maxNesting = Math.max(maxNesting, ++d);
      else if (ch === "}") d = Math.max(0, d - 1);
    }
  }
  const cyclomatic = 1 + branches + loops;
  return { lines, codeLines, functions, branches, loops, maxNesting, cyclomatic };
}

/** [tool_3 assign]: assign a complexity tier from the metrics. */
export function assignComplexity(m: CodeMetrics): ComplexityTier {
  const points =
    (m.cyclomatic > 20 ? 2 : m.cyclomatic > 8 ? 1 : 0) +
    (m.codeLines > 150 ? 2 : m.codeLines > 40 ? 1 : 0) +
    (m.maxNesting > 4 ? 2 : m.maxNesting > 2 ? 1 : 0) +
    (m.functions > 8 ? 1 : 0);
  return points >= 4 ? "complex" : points >= 2 ? "moderate" : "simple";
}

export function analyzeCode(code: string) {
  const language = matchLanguage(code); // r2_1
  const metrics = extractMetrics(code, language); // r3_1
  const complexity = assignComplexity(metrics); // r4_1
  return { language, metrics, complexity };
}
