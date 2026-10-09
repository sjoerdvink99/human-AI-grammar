import type { ReactNode } from "react";

export function Feature({ title, text, children }: { title: string; text: ReactNode; children: ReactNode }) {
  return (
    <section className="mt-28 sm:mt-40">
      <div className="reveal grid gap-x-20 gap-y-4 lg:grid-cols-2 lg:items-end">
        <h2 className="text-3xl font-semibold tracking-tight text-balance sm:text-4xl">{title}</h2>
        <p className="max-w-xl text-base leading-relaxed text-pretty text-muted">{text}</p>
      </div>
      <div className="mt-12 sm:mt-16">{children}</div>
    </section>
  );
}
