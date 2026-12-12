import type { Locale } from './lab-schema';
import { fill } from './i18n';

/** Engine messages. Labs can override any key through lab.strings. */
export const ENGINE_STRINGS: Record<Locale, Record<string, string>> = {
  en: {
    'check.brokenFile': 'Not verified: {file} does not compile. Line {line}: {error}',
    'check.unverified': 'Not verified: {why}',
    'sim.noScenario': 'Unknown scenario "{id}".',
    'sim.compileFailed': 'Compilation failed in {file}:{line}: {message}',
    'sim.setupDone': 'Setup: ran "{scenario}" first.',
    'sim.setupFailed': 'Setup: "{scenario}" did not complete, continuing anyway.',
    'sim.stopped': 'Stopped at {node}: {reason}',
    'sim.complete': 'Flow complete.',
    'sim.lockedHops': 'The flow stops here for now: {count} more hop(s) unlock in later steps.',
    'sim.notVerified': 'Not verified: {why}',
    'sim.missingCode': 'Missing code: {what}.',
    'sim.noHttpCall': 'No request is sent: {what}.',
    'sim.unhandled': 'Unhandled exception: {error}',
    'sim.httpNoThrow': 'package:http does not throw on status {status}. Your code keeps going with the error body.',
    'sim.storageMissing': 'Nothing is stored: {what}.',
    'sim.wrongStore': 'expected {expected} but the code uses {actual}',
    'sim.nothingToWrite': 'There is no value to store (the request did not succeed).',
    'sim.expectFailed': 'The flow ended without reaching {conds}. Last error: {error}',
  },
  ar: {
    'check.brokenFile': 'لم يُتحقَّق: الملف {file} لا يُترجَم. السطر {line}: {error}',
    'check.unverified': 'لم يُتحقَّق: {why}',
    'sim.noScenario': 'سيناريو غير معروف "{id}".',
    'sim.compileFailed': 'فشل التحويل البرمجي في {file}:{line}: {message}',
    'sim.setupDone': 'تهيئة: شُغِّل "{scenario}" أولاً.',
    'sim.setupFailed': 'تهيئة: لم يكتمل "{scenario}"، نتابع مع ذلك.',
    'sim.stopped': 'توقّف عند {node}: {reason}',
    'sim.complete': 'اكتمل المسار.',
    'sim.lockedHops': 'يتوقف المسار هنا حالياً: تُفتح {count} قفزة إضافية في الخطوات القادمة.',
    'sim.notVerified': 'لم يُتحقَّق: {why}',
    'sim.missingCode': 'كود ناقص: {what}.',
    'sim.noHttpCall': 'لا يُرسَل أي طلب: {what}.',
    'sim.unhandled': 'استثناء غير معالَج: {error}',
    'sim.httpNoThrow': 'حزمة http لا ترمي استثناءً عند الحالة {status}. يتابع كودك العمل مع جسم الخطأ.',
    'sim.storageMissing': 'لم يُخزَّن شيء: {what}.',
    'sim.wrongStore': 'المتوقع {expected} لكن الكود يستخدم {actual}',
    'sim.nothingToWrite': 'لا توجد قيمة للتخزين (لم ينجح الطلب).',
    'sim.expectFailed': 'انتهى المسار دون الوصول إلى {conds}. آخر خطأ: {error}',
  },
};

export function makeT(locale: Locale, ...extra: Array<Partial<Record<Locale, Record<string, string>>> | undefined>) {
  const table: Record<string, string> = { ...ENGINE_STRINGS.en, ...ENGINE_STRINGS[locale] };
  for (const e of extra) if (e) Object.assign(table, e.en ?? {}, e[locale] ?? {});
  return (key: string, vars: Record<string, string | number | undefined> = {}) => fill(table[key] ?? key, vars);
}
