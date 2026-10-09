// tool_3 modify: widget_html_1 + widget_callback_1 -> widget_html_2 + widget_callback_2
// Sanitizes generated widget HTML and checks the generated callback before mounting.
import DOMPurify from "dompurify";
import type { WidgetCode } from "./types";

const FORBIDDEN = [
  /\bfetch\b/, /\bXMLHttpRequest\b/, /\bWebSocket\b/, /\bimportScripts\b/, /\bimport\s*\(/,
  /\beval\b/, /\bFunction\s*\(/, /\bdocument\b/, /\bwindow\b/, /\blocalStorage\b/, /\bpostMessage\b/,
];

export const CALLBACK_PARAMS = ["values", "spec", "ctx"] as const;

/** Strip a model-written `function (...) { ... }` wrapper down to its body if present. */
export function callbackBody(code: string): string {
  const src = code.trim().replace(/^```\w*\n?|```$/g, "").trim();
  const m = src.match(/^(?:async\s+)?function\s*\w*\s*\(([^)]*)\)\s*\{([\s\S]*)\}\s*;?$/);
  if (m) return m[2];
  const a = src.match(/^\(?([\w\s,]*)\)?\s*=>\s*\{([\s\S]*)\}\s*;?$/);
  if (a) return a[2];
  return src;
}

export function checkCallback(code: string): { body: string; error?: string } {
  const body = callbackBody(code);
  for (const re of FORBIDDEN) if (re.test(body)) return { body, error: `Callback uses a forbidden API (${re.source}).` };
  try {
    // Compile only (never called here) to catch syntax errors.
    new Function(...CALLBACK_PARAMS, body);
  } catch (e) {
    return { body, error: `Callback has a syntax error: ${(e as Error).message}` };
  }
  if (!/\breturn\b/.test(body)) return { body, error: "Callback never returns a result." };
  return { body };
}

export function sanitizeHtml(html: string, purify: { sanitize: (s: string, o: any) => unknown } = DOMPurify as any): string {
  return String(
    purify.sanitize(html, {
      FORBID_TAGS: ["script", "style", "iframe", "object", "embed", "link", "meta", "form", "img", "video", "audio"],
      FORBID_ATTR: ["style", "action", "formaction", "href", "src"],
      ALLOW_DATA_ATTR: true,
    }),
  );
}

/** tool_3 modify. Throws if the result would not be a usable widget. */
export function sanitizeWidget(code: WidgetCode, purify?: { sanitize: (s: string, o: any) => unknown }): WidgetCode {
  const html = sanitizeHtml(code.html, purify);
  if (!/<(input|select|textarea|button)\b/i.test(html)) throw new Error("Widget HTML contains no input controls.");
  if (!/\bname\s*=/.test(html)) throw new Error("Widget controls have no name attributes.");
  const { body, error } = checkCallback(code.callback);
  if (error) throw new Error(error);
  return { title: code.title.slice(0, 80) || "Widget", html, callback: body };
}
