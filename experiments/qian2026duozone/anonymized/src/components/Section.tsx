import { useState, type ReactNode } from "react";

export function Section({ n, title, ids, children, defaultOpen = true }: { n: number; title: string; ids: string; children: ReactNode; defaultOpen?: boolean }) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <section className="section">
      <header onClick={() => setOpen(!open)}>
        <span className="num">{n}</span>
        <span className="title">{title}</span>
        <span className="ids">{ids}</span>
        <span className="chev">{open ? "▾" : "▸"}</span>
      </header>
      {open && <div className="body">{children}</div>}
    </section>
  );
}
