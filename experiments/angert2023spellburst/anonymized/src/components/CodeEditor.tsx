// `artifact formal` shown with syntax highlighting.
import CodeMirror from '@uiw/react-codemirror';
import { json } from '@codemirror/lang-json';

const extensions = [json()];

export function CodeEditor({ value, onChange, height = '260px', readOnly = false }: { value: string; onChange?: (v: string) => void; height?: string; readOnly?: boolean }) {
  return (
    <div className="code-editor">
      <CodeMirror value={value} height={height} extensions={extensions} readOnly={readOnly} onChange={onChange} basicSetup={{ foldGutter: true, lineNumbers: true }} />
    </div>
  );
}
