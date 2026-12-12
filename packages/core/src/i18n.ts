import type { Locale, Localized } from './lab-schema';

export function loc(l: Localized | undefined, locale: Locale): string {
  if (l == null) return '';
  if (typeof l === 'string') return l;
  return l[locale] ?? l.en ?? Object.values(l)[0] ?? '';
}

/** Replace {name} placeholders. Unknown placeholders are left as is. */
export function fill(text: string, vars: Record<string, string | number | undefined>): string {
  return text.replace(/\{(\w+)\}/g, (m, k) => (vars[k] != null ? String(vars[k]) : m));
}
