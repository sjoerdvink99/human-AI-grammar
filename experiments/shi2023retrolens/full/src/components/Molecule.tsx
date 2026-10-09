/** A molecule depiction. The SVG comes from the cheminformatics toolkit on the server. */
import { depictUrl } from '../api';

export function Molecule({
  smiles,
  width = 180,
  height = 120,
  title,
}: {
  smiles: string;
  width?: number;
  height?: number;
  title?: string;
}) {
  return (
    <img
      className="molecule"
      src={depictUrl(smiles, width, height)}
      width={width}
      height={height}
      alt={smiles}
      title={title ?? smiles}
      draggable={false}
    />
  );
}
