import { createContext, useContext } from 'react';

/** The id of the canvas a node component is rendered in. */
export const CanvasIdContext = createContext<string>('');
export const useCanvasId = () => useContext(CanvasIdContext);
