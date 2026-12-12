import '../src/index';
import type { ArchLabElement } from '../src/index';

const lab = document.getElementById('lab') as ArchLabElement;
const log = document.getElementById('log')!;

// Remember the chosen language across reloads (the lab session itself is saved by the element).
const saved = localStorage.getItem('arch-lab-demo-locale');
if (saved) lab.setAttribute('locale', saved);
document.documentElement.dir = lab.getAttribute('locale') === 'ar' ? 'rtl' : 'ltr';

for (const b of document.querySelectorAll<HTMLButtonElement>('[data-locale]')) {
  b.onclick = () => {
    lab.setAttribute('locale', b.dataset.locale!);
    document.documentElement.dir = b.dataset.locale === 'ar' ? 'rtl' : 'ltr';
    localStorage.setItem('arch-lab-demo-locale', b.dataset.locale!);
  };
}
document.getElementById('reset')!.onclick = () => {
  localStorage.removeItem('arch-lab:demo');
  location.reload();
};

// Example onRun hook: a host can add reviewer notes (no LLM, just rules).
lab.onRun = ({ files, analysis }) => {
  const notes: string[] = [];
  for (const [path, src] of Object.entries(files)) {
    if (/print\(.*token/i.test(src)) notes.push(`${path}: avoid printing tokens, logs end up in crash reports.`);
  }
  if (analysis.trace.stoppedAt) notes.push('Tip: open the Flow panel to see where the request stopped.');
  return { notes };
};

lab.addEventListener('progress', (e) => { const d = (e as unknown as CustomEvent).detail; log.textContent = `progress: ${d.stageId} / ${d.stepId} (${d.completed.length} steps done)`; });
lab.addEventListener('run', (e) => { const r = (e as CustomEvent).detail.result; log.textContent = `run: ${r.stepComplete ? 'step complete' : 'not yet'} · ${r.trace.hops.length} hops`; });
lab.addEventListener('complete', () => { log.textContent = 'All stages complete!'; });

// Test hook for scripts/smoke.mjs: set the active editor's text.
import { monaco } from '../src/monaco';
(window as unknown as { __setCode: (s: string) => void }).__setCode = (s: string) => monaco.editor.getEditors()[0]?.getModel()?.setValue(s);
