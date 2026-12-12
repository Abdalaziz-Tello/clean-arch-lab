import * as monaco from 'monaco-editor/esm/vs/editor/edcore.main';
import 'monaco-editor/esm/vs/basic-languages/dart/dart.contribution';
import 'monaco-editor/esm/vs/basic-languages/yaml/yaml.contribution';
import EditorWorker from 'monaco-editor/esm/vs/editor/editor.worker?worker';

// Monaco's CSS as one string, injected once, so the element works from a plain <script type="module"> (library build).
import monacoCss from 'monaco-editor/min/vs/editor/editor.main.css?inline';
if (typeof document !== 'undefined' && !document.getElementById('arch-lab-monaco-css')) {
  const style = document.createElement('style');
  style.id = 'arch-lab-monaco-css';
  style.textContent = monacoCss;
  document.head.append(style);
}

const g = self as unknown as { MonacoEnvironment?: { getWorker(): Worker } };
g.MonacoEnvironment ??= { getWorker: () => new EditorWorker() };

export { monaco };
