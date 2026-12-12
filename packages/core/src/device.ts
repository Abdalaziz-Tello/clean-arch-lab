/** Simulated device: what the app has written to disk. Persisted with the student's session. */
export interface DeviceState {
  /** shared_preferences values by key (without the `flutter.` prefix). */
  prefs: Record<string, string>;
  /** flutter_secure_storage values by key. */
  secure: Record<string, string>;
  /** Scenario ids that completed on this device (used for silent setup). */
  history: string[];
  /** Check-ins the mock server has accepted (server state survives between runs). */
  serverCheckIns: { sessionId: string; checkedAt: string }[];
}

export function emptyDevice(): DeviceState {
  return { prefs: {}, secure: {}, history: [], serverCheckIns: [] };
}

export function cloneDevice(d: DeviceState): DeviceState {
  return JSON.parse(JSON.stringify(d));
}

export interface StorageFileView {
  id: 'prefs-android' | 'prefs-ios' | 'secure-android' | 'secure-keys-android' | 'keychain-ios';
  platform: 'android' | 'ios';
  path: string;
  encrypted: boolean;
  content: string;
  /** i18n key for the explanation shown under the file. */
  noteKey: string;
  empty: boolean;
}

const SECURE_PREFIX = 'VGhpcyBpcyB0aGUgcHJlZml4IGZvciBhIHNlY3VyZSBzdG9yYWdlCg';
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** Deterministic stand-in for AES-GCM ciphertext (12-byte IV + data + 16-byte tag), Base64. Not real crypto. */
export function fakeCiphertext(value: string, salt: string): string {
  let h = 2166136261;
  const bytes: number[] = [];
  const src = salt + '\u0000' + value;
  const n = 12 + new TextEncoder().encode(value).length + 16;
  for (let i = 0; i < n; i++) {
    h ^= src.charCodeAt(i % src.length) + i;
    h = Math.imul(h, 16777619) >>> 0;
    bytes.push(h & 0xff);
  }
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return typeof btoa === 'function' ? btoa(bin) : Buffer.from(bin, 'binary').toString('base64');
}

export function storageViews(d: DeviceState, appId = 'app.hader'): StorageFileView[] {
  const prefKeys = Object.keys(d.prefs).sort();
  const xml = (rows: string[]) => `<?xml version='1.0' encoding='utf-8' standalone='yes' ?>\n<map>\n${rows.join('\n')}${rows.length ? '\n' : ''}</map>`;
  const prefsAndroid = xml(prefKeys.map((k) => `    <string name="flutter.${esc(k)}">${esc(d.prefs[k])}</string>`));
  const prefsIos = `<?xml version="1.0" encoding="UTF-8"?>\n<plist version="1.0">\n<dict>\n${prefKeys.map((k) => `    <key>flutter.${esc(k)}</key>\n    <string>${esc(d.prefs[k])}</string>`).join('\n')}${prefKeys.length ? '\n' : ''}</dict>\n</plist>`;
  const secKeys = Object.keys(d.secure).sort();
  const secureAndroid = xml(secKeys.map((k) => `    <string name="${SECURE_PREFIX}_${esc(k)}">${fakeCiphertext(d.secure[k], k)}</string>`));
  const keysAndroid = secKeys.length
    ? xml([`    <string name="${SECURE_PREFIX}">${fakeCiphertext('aes-256-key', 'rsa-wrapped')}</string>`]) + '\n<!-- AES key, wrapped with an RSA key pair that never leaves AndroidKeyStore -->'
    : xml([]);
  const keychain = secKeys.map((k) => [
    `kSecClass        = kSecClassGenericPassword`,
    `kSecAttrService  = "flutter_secure_storage_service"`,
    `kSecAttrAccount  = "${k}"`,
    `kSecAttrAccessible = kSecAttrAccessibleWhenUnlocked`,
    `kSecAttrSynchronizable = false`,
    `kSecValueData    = <encrypted by the Keychain, ${new TextEncoder().encode(d.secure[k]).length} bytes>`,
  ].join('\n')).join('\n\n');
  return [
    { id: 'prefs-android', platform: 'android', path: `/data/data/${appId}/shared_prefs/FlutterSharedPreferences.xml`, encrypted: false, content: prefsAndroid, noteKey: 'storage.prefs.android', empty: !prefKeys.length },
    { id: 'prefs-ios', platform: 'ios', path: `<app sandbox>/Library/Preferences/${appId}.plist`, encrypted: false, content: prefsIos, noteKey: 'storage.prefs.ios', empty: !prefKeys.length },
    { id: 'secure-android', platform: 'android', path: `/data/data/${appId}/shared_prefs/FlutterSecureStorage.xml`, encrypted: true, content: secureAndroid, noteKey: 'storage.secure.android', empty: !secKeys.length },
    { id: 'secure-keys-android', platform: 'android', path: `/data/data/${appId}/shared_prefs/FlutterSecureKeyStorage.xml`, encrypted: true, content: keysAndroid, noteKey: 'storage.secure.keys', empty: !secKeys.length },
    { id: 'keychain-ios', platform: 'ios', path: 'iOS Keychain (outside the app sandbox)', encrypted: true, content: keychain || '(no items)', noteKey: 'storage.secure.ios', empty: !secKeys.length },
  ];
}

/** Pending check-ins stored as a JSON list under `key`. */
export function readQueue(d: DeviceState, key: string): { sessionId: string; checkedAt: string }[] {
  const raw = d.prefs[key];
  if (!raw) return [];
  try {
    const v = JSON.parse(raw);
    return Array.isArray(v) ? v.map((x) => (typeof x === 'string' ? JSON.parse(x) : x)) : [];
  } catch {
    return [];
  }
}
