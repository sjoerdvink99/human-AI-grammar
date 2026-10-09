// Process 2 results: capture -> processed_image -> pieces/used_colors -> segments -> suggested_colors -> ai_palettes
import type { Round } from "../types";

export function RoundView({ round, matching, onUseColor }: { round: Round; matching: boolean; onUseColor: (c: string) => void }) {
  const open = round.segments.filter((s) => !s.colored).length;
  return (
    <section className="panel">
      <h2>
        Round {round.id} <span className="tag">{round.request}</span> <span className="tag">{round.source}</span>
      </h2>
      <div className="strip">
        {round.capture && <Figure src={round.capture} caption="capture" />}
        <Figure src={round.processed_image} caption="processed_image" />
        <Figure src={round.pieces_image} caption={`pieces (${round.pieces.length})`} />
        <Figure src={round.segments_image} caption={`segments (${round.segments.length}, ${open} open)`} />
      </div>
      <div className="row wrap">
        <strong>used_colors</strong>
        {round.used_colors.length === 0 && <span className="muted">none yet — the model will start a palette</span>}
        {round.used_colors.map((u) => (
          <span key={u.hex} className="swatch-label">
            <span className="chip big" style={{ background: u.hex }} /> {u.hex} <span className="muted">×{u.pieces}</span>
          </span>
        ))}
      </div>
      {matching && <p className="loading">Matching colours with the model…</p>}
      {round.suggested_colors && (
        <>
          <h3>
            suggested_colors <span className="muted">via {round.match_source}</span>
          </h3>
          {round.match_note && <p className="error small">Model unavailable, used embedding ranking: {round.match_note}</p>}
          <ul className="suggestions">
            {round.suggested_colors.map((s) => (
              <li key={s.hex}>
                <button className="swatch" style={{ background: s.hex }} title="Paint with this colour" onClick={() => onUseColor(s.hex)} />
                <code>{s.hex}</code>
                {s.matches && (
                  <span className="muted">
                    {" "}matches <span className="chip" style={{ background: s.matches }} />
                  </span>
                )}
                <span className="reason">{s.reason}</span>
              </li>
            ))}
          </ul>
        </>
      )}
      {round.ai_palettes && round.ai_palettes.length === 0 && (
        <p className="muted">No uncoloured segments left — nothing to complete.</p>
      )}
    </section>
  );
}

function Figure({ src, caption }: { src: string; caption: string }) {
  return (
    <figure>
      <img src={src} alt={caption} />
      <figcaption>{caption}</figcaption>
    </figure>
  );
}
