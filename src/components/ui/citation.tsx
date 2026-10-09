export function Citation({ text, format, mono = false }: { text: string; format: string; mono?: boolean }) {
  return (
    <div className="relative rounded border border-line bg-wash">
      <pre
        className={`px-4 pt-3 pb-8 leading-6 ${mono ? "overflow-x-auto font-mono text-[12.5px] whitespace-pre" : "font-sans text-[14px] break-words whitespace-pre-wrap"}`}
      >
        {text}
      </pre>
      <span className="absolute right-4 bottom-2.5 text-[11px] font-medium tracking-wide text-faint uppercase">{format}</span>
    </div>
  );
}
