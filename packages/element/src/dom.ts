type Child = Node | string | null | undefined | false | Child[];

/** Tiny DOM builder: h('div', { class: 'x', onclick: fn }, 'text', child). Strings are text, never HTML. */
export function h<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Record<string, unknown> = {}, ...children: Child[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v as EventListener);
    else if (k === 'class') el.className = String(v);
    else if (k === 'dataset') Object.assign(el.dataset, v);
    else if (v === true) el.setAttribute(k, '');
    else el.setAttribute(k, String(v));
  }
  append(el, children);
  return el;
}

export function append(el: Node, children: Child[]) {
  for (const c of children.flat(Infinity as 1) as Child[]) {
    if (c == null || c === false) continue;
    el.appendChild(typeof c === 'string' ? document.createTextNode(c) : (c as Node));
  }
}

/** Left-to-right island inside RTL text (code, paths, URLs). */
export const ltr = (text: string, cls = '') => h('bdi', { dir: 'ltr', class: cls }, text);

/**
 * Minimal, safe markdown: paragraphs, "- " bullets, ```fenced code```, `code`, **bold**. Everything is text nodes.
 */
export function markdown(src: string): HTMLElement {
  const root = h('div', { class: 'al-md' });
  // fenced blocks first: they may hold blank lines, and their text stays as written (LTR)
  const parts = src.split(/```[\w-]*\n?([\s\S]*?)```/);
  parts.forEach((part, i) => {
    if (i % 2 === 1) { root.append(h('pre', { class: 'al-code', dir: 'ltr' }, h('code', {}, part.replace(/\n$/, '')))); return; }
    for (const b of part.split(/\n{2,}/)) {
      const lines = b.split('\n').filter((l) => l.trim() !== '');
      if (!lines.length) continue;
      if (lines.every((l) => /^\s*- /.test(l))) {
        root.append(h('ul', {}, lines.map((l) => h('li', {}, inline(l.replace(/^\s*- /, ''))))));
      } else {
        root.append(h('p', {}, inline(lines.join(' '))));
      }
    }
  });
  return root;
}

function inline(s: string): Node[] {
  const out: Node[] = [];
  const re = /`([^`]+)`|\*\*([^*]+)\*\*/g;
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(s))) {
    if (m.index > last) out.push(document.createTextNode(s.slice(last, m.index)));
    out.push(m[1] != null ? h('code', { dir: 'ltr' }, m[1]) : h('strong', {}, m[2]));
    last = m.index + m[0].length;
  }
  if (last < s.length) out.push(document.createTextNode(s.slice(last)));
  return out;
}
