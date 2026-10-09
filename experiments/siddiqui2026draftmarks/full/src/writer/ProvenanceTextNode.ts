// tool_1 (client side): a Lexical text node that remembers which interaction / AI output it came from.
// Human typing inside it stays in the node (a revision of AI text); typing at its edges creates plain text.
import {
  $applyNodeReplacement,
  $getSelection,
  $getState,
  $isRangeSelection,
  $setState,
  createState,
  type LexicalEditor,
  TextNode,
  type EditorConfig,
  type LexicalNode,
  type LexicalUpdateJSON,
  type NodeKey,
  type SerializedTextNode,
  type Spread,
} from 'lexical';
import { useEffect } from 'react';
import { useLexicalComposerContext } from '@lexical/react/LexicalComposerContext';

/**
 * Provenance is also kept in NodeState: Lexical copies NodeState when it splits a text node (e.g. Enter
 * inside AI text) but creates plain TextNodes for the pieces. A transform turns those back into
 * ProvenanceTextNodes so no AI text loses its origin.
 */
export const provenanceState = createState('provenance', {
  parse: (v): { interactionId: string; outputId: string } | null =>
    v && typeof v === 'object' && typeof (v as { interactionId?: unknown }).interactionId === 'string'
      ? (v as { interactionId: string; outputId: string })
      : null,
});

export type SerializedProvenanceTextNode = Spread<{ interactionId: string; outputId: string }, SerializedTextNode>;

export class ProvenanceTextNode extends TextNode {
  __interactionId: string;
  __outputId: string;

  static getType(): string {
    return 'provenance-text';
  }

  static clone(node: ProvenanceTextNode): ProvenanceTextNode {
    return new ProvenanceTextNode(node.__text, node.__interactionId, node.__outputId, node.__key);
  }

  constructor(text = '', interactionId = '', outputId = '', key?: NodeKey) {
    super(text, key);
    this.__interactionId = interactionId;
    this.__outputId = outputId;
  }

  static importJSON(json: SerializedProvenanceTextNode): ProvenanceTextNode {
    return $createProvenanceTextNode('', json.interactionId, json.outputId).updateFromJSON(json);
  }

  updateFromJSON(json: LexicalUpdateJSON<SerializedProvenanceTextNode>): this {
    const self = super.updateFromJSON(json);
    const w = self.getWritable();
    w.__interactionId = json.interactionId;
    w.__outputId = json.outputId;
    return $setState(w, provenanceState, { interactionId: json.interactionId, outputId: json.outputId });
  }

  exportJSON(): SerializedProvenanceTextNode {
    return { ...super.exportJSON(), interactionId: this.__interactionId, outputId: this.__outputId };
  }

  createDOM(config: EditorConfig): HTMLElement {
    const dom = super.createDOM(config);
    dom.classList.add('ai-text');
    dom.dataset.interaction = this.__interactionId;
    return dom;
  }

  canInsertTextBefore(): boolean {
    return false;
  }

  canInsertTextAfter(): boolean {
    return false;
  }
}

export function $createProvenanceTextNode(text: string, interactionId: string, outputId: string): ProvenanceTextNode {
  const node = $applyNodeReplacement(new ProvenanceTextNode(text, interactionId, outputId));
  return $setState(node, provenanceState, { interactionId, outputId });
}

/** registers the transform that restores provenance on split pieces; returns the unregister function */
export function registerProvenanceTransform(editor: LexicalEditor): () => void {
  return editor.registerNodeTransform(TextNode, (node) => {
    if (node instanceof ProvenanceTextNode) return;
    const prov = $getState(node, provenanceState);
    if (!prov) return;
    const replacement = $createProvenanceTextNode(node.getTextContent(), prov.interactionId, prov.outputId);
    replacement.setFormat(node.getFormat()).setStyle(node.getStyle());
    const sel = $getSelection();
    const key = node.getKey();
    node.replace(replacement, false);
    // keep the caret where it was (e.g. at the start of the piece after pressing Enter)
    if ($isRangeSelection(sel)) {
      for (const pt of [sel.anchor, sel.focus]) if (pt.key === key) pt.set(replacement.getKey(), pt.offset, 'text');
    }
  });
}

export function $isProvenanceTextNode(node: LexicalNode | null | undefined): node is ProvenanceTextNode {
  return node instanceof ProvenanceTextNode;
}

/** React plugin: <ProvenancePlugin /> inside the LexicalComposer */
export function ProvenancePlugin(): null {
  const [editor] = useLexicalComposerContext();
  useEffect(() => registerProvenanceTransform(editor), [editor]);
  return null;
}
