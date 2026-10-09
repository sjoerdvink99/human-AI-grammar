// Two representations exchanged by a human transform and a generative model transform (dashed, as ~ in the graphs).
export function Logo({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" aria-hidden className={className}>
      <rect x="2" y="8.5" width="7" height="7" rx="2" className="fill-white stroke-faint" />
      <rect x="15" y="8.5" width="7" height="7" rx="2" className="fill-white stroke-faint" />
      <path d="M5.5 7A6.5 4.5 0 0 1 18.5 7" className="stroke-human" />
      <path d="M16.75 5.25h3.5L18.5 7.5Z" strokeWidth={1} className="fill-human stroke-human" />
      <path d="M18.5 17A6.5 4.5 0 0 1 5.5 17" pathLength={10} strokeDasharray="1 1.25" className="stroke-model" />
      <path d="M7.25 18.75h-3.5L5.5 16.5Z" strokeWidth={1} className="fill-model stroke-model" />
    </svg>
  );
}
