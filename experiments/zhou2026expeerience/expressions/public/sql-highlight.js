// Minimal SQL syntax highlighter (formal medium). Shared by browser and tests.
const KW = new Set(`SELECT FROM WHERE AND OR NOT IN IS NULL AS JOIN INNER LEFT RIGHT FULL OUTER CROSS ON GROUP BY ORDER
HAVING LIMIT OFFSET DISTINCT UNION ALL EXCEPT INTERSECT CASE WHEN THEN ELSE END ASC DESC WITH BETWEEN LIKE EXISTS
INSERT INTO VALUES UPDATE SET DELETE CREATE TABLE PRIMARY KEY FOREIGN REFERENCES OVER PARTITION TRUE FALSE`.split(/\s+/));
const FN = new Set('COUNT SUM AVG MIN MAX ROUND COALESCE LOWER UPPER LENGTH SUBSTR CAST DATE STRFTIME ROW_NUMBER RANK DENSE_RANK ABS IFNULL NULLIF'.split(' '));

export const escapeHTML = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export function highlightSQL(sql) {
  const re = /(--[^\n]*)|('(?:[^']|'')*'?)|(\b\d+(?:\.\d+)?\b)|([A-Za-z_][A-Za-z0-9_]*)|([\s\S])/g;
  let out = '', m;
  while ((m = re.exec(sql ?? ''))) {
    const [tok, cmt, str, num, word] = m;
    if (cmt) out += `<span class="cmt">${escapeHTML(tok)}</span>`;
    else if (str) out += `<span class="str">${escapeHTML(tok)}</span>`;
    else if (num) out += `<span class="numl">${tok}</span>`;
    else if (word && KW.has(word.toUpperCase())) out += `<span class="kw">${tok}</span>`;
    else if (word && FN.has(word.toUpperCase())) out += `<span class="fn">${tok}</span>`;
    else out += escapeHTML(tok);
  }
  return out;
}
