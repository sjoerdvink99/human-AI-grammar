export function Logo({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 96 96" aria-hidden className={className}>
      <g fill="none" strokeWidth={7.5} strokeLinecap="round" strokeLinejoin="round">
        <path d="M36 20H24a8 8 0 0 0-8 8v12a8 8 0 0 0 8 8h24" stroke="#233A50" />
        <path d="M48 48h24a8 8 0 0 1 8 8v12a8 8 0 0 1-8 8H60" stroke="#16877E" />
      </g>
      <circle cx="36" cy="20" r="7" fill="#233A50" />
      <path d="M48 38.5 57.5 48 48 57.5 38.5 48Z" fill="#233A50" />
      <rect x="53" y="69" width="14" height="14" rx="2" fill="#16877E" />
    </svg>
  );
}
