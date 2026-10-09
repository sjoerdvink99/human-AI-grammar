// Renders (already sanitised) SVG through <img>, so no script in it can execute.
export function SvgImage({ svg, alt, className }: { svg: string | null | undefined; alt: string; className?: string }) {
  if (!svg) return <div className={`svg-empty ${className ?? ""}`}>no illustration</div>;
  return <img className={`svg-img ${className ?? ""}`} alt={alt} src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`} />;
}

export function Spinner({ label }: { label: string }) {
  return (
    <span className="spinner">
      <span className="dot" /> {label}
    </span>
  );
}
