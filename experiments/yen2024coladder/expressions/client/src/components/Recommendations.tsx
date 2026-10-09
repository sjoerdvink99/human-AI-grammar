// recommendations_1: instruction language* — P4 [human select] picks one.
export default function Recommendations(props: {
  items: string[] | null;
  loading: boolean;
  onSelect: (text: string) => void;
  onClose: () => void;
  disabled: boolean;
}) {
  if (props.loading) return <div className="recs pulse">Looking for useful next steps…</div>;
  if (!props.items) return null;
  return (
    <div className="recs">
      <div className="recs-head">
        <strong>Suggested next steps</strong>
        <span className="hint">click one to add it and update the code</span>
        <button className="link-btn" onClick={props.onClose}>
          close
        </button>
      </div>
      {props.items.map((r) => (
        <button key={r} className="rec" disabled={props.disabled} onClick={() => props.onSelect(r)}>
          + {r}
        </button>
      ))}
    </div>
  );
}
