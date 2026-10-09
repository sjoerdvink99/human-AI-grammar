// SVG glyphs for the clickable process marks: eraser crumbs and residual glue.
// Masking tape and smudges are CSS treatments of the passage itself (see styles.css).

export function CrumbsGlyph() {
  return (
    <svg width="22" height="14" viewBox="0 0 22 14" aria-hidden>
      <path d="M2 9 l2.5 -1.2 l1.3 2 l-2 1.6 z" fill="#d9a3a8" />
      <path d="M8 4 l3 0.4 l-0.4 2.6 l-2.6 -0.6 z" fill="#c98f96" />
      <path d="M12.5 10 l2 -1.4 l1.6 1.8 l-1.9 1.3 z" fill="#e0b4b8" />
      <path d="M17 5.5 l2.4 0.7 l-1 2 z" fill="#cf9aa0" />
      <circle cx="6" cy="12.3" r="0.9" fill="#b98a8f" />
      <circle cx="19.5" cy="11" r="0.8" fill="#b98a8f" />
    </svg>
  );
}

export function GlueGlyph({ count }: { count: number }) {
  return (
    <svg width="26" height="16" viewBox="0 0 26 16" aria-hidden>
      <path
        d="M3 9 C2 5 7 3 10 4.5 C13 2 19 2.5 21 5.5 C25 6.5 24.5 11 21 12 C18 14.5 12 14 9.5 12.5 C6 14 2.5 12 3 9 Z"
        fill="rgba(235, 214, 120, 0.55)"
        stroke="rgba(190, 160, 60, 0.6)"
        strokeWidth="0.7"
      />
      <ellipse cx="9" cy="6.5" rx="2.2" ry="0.9" fill="rgba(255,255,255,0.7)" />
      {count > 1 && (
        <text x="16" y="11" fontSize="7" fill="#7a6420" fontFamily="sans-serif">
          {count}
        </text>
      )}
    </svg>
  );
}
