import { useMemo } from 'react';
import type { Model3D } from '../../shared/types';
import { renderThumbnail } from '../lib/three';

/** Still rendering of a Model3D. */
export function ModelPreview({ model }: { model: Model3D }) {
  const url = useMemo(() => renderThumbnail(model), [model]);
  return <img src={url} alt={model.name} title={`${model.name} — ${model.parts.length} parts`} />;
}
