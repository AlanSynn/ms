// Hashes, HMACs, sealed card codes, and signed OAuth state. Keys are derived
// from CLASS_SECRET per purpose and cached per isolate.

const encoder = new TextEncoder();
const decoder = new TextDecoder();

export const base64url = (bytes: Uint8Array) => {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};
export const fromBase64url = (text: string): Uint8Array => {
  if (!/^[A-Za-z0-9_-]*$/.test(text)) throw new Error('Invalid base64url');
  const padded = text.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((text.length + 3) % 4);
  const binary = atob(padded);
  return Uint8Array.from(binary, character => character.charCodeAt(0));
};
const hex = (buffer: ArrayBuffer) => Array.from(new Uint8Array(buffer), byte => byte.toString(16).padStart(2, '0')).join('');

export const sha256Hex = async (data: string | Uint8Array<ArrayBuffer>) =>
  hex(await crypto.subtle.digest('SHA-256', typeof data === 'string' ? encoder.encode(data) : data));

/** Constant-time comparison for equal-length secrets such as hashes and signatures. */
export const sameText = (left: string, right: string) => {
  if (left.length !== right.length) return false;
  let difference = 0;
  for (let index = 0; index < left.length; index++) difference |= left.charCodeAt(index) ^ right.charCodeAt(index);
  return difference === 0;
};

const hmacKeys = new Map<string, Promise<CryptoKey>>();
const hmacKey = (secret: string, purpose: string) => {
  const id = `${purpose}\u0000${secret}`;
  let key = hmacKeys.get(id);
  if (!key) {
    key = crypto.subtle.importKey('raw', encoder.encode(`${purpose}:${secret}`), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
    hmacKeys.set(id, key);
  }
  return key;
};
export const hmacHex = async (secret: string, purpose: string, message: string) =>
  hex(await crypto.subtle.sign('HMAC', await hmacKey(secret, purpose), encoder.encode(message)));

const boxKeys = new Map<string, Promise<CryptoKey>>();
const boxKey = (secret: string) => {
  let key = boxKeys.get(secret);
  if (!key) {
    key = crypto.subtle.importKey('raw', encoder.encode(secret), 'HKDF', false, ['deriveKey']).then(material =>
      crypto.subtle.deriveKey(
        { name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(0), info: encoder.encode('motioncraft-class-code-box') },
        material, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'],
      ));
    boxKeys.set(secret, key);
  }
  return key;
};

/** Seals a card code so the teacher can reprint it; the database alone cannot read it. */
export const sealText = async (secret: string, text: string, iv: Uint8Array<ArrayBuffer>) => {
  const sealed = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await boxKey(secret), encoder.encode(text)));
  const out = new Uint8Array(iv.length + sealed.length);
  out.set(iv);
  out.set(sealed, iv.length);
  return base64url(out);
};
export const openText = async (secret: string, box: string) => {
  const bytes = fromBase64url(box);
  const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes.slice(0, 12) }, await boxKey(secret), bytes.slice(12));
  return decoder.decode(plain);
};

/** `payload.signature`, where payload is base64url JSON. */
export const signJson = async (secret: string, purpose: string, value: unknown) => {
  const payload = base64url(encoder.encode(JSON.stringify(value)));
  return `${payload}.${await hmacHex(secret, purpose, payload)}`;
};
export const verifyJson = async <T>(secret: string, purpose: string, token: string): Promise<T | null> => {
  const [payload, signature, extra] = token.split('.');
  if (!payload || !signature || extra !== undefined) return null;
  if (!sameText(signature, await hmacHex(secret, purpose, payload))) return null;
  try { return JSON.parse(decoder.decode(fromBase64url(payload))) as T; } catch { return null; }
};

export const randomToken = (random: (bytes: number) => Uint8Array, bytes: number) => base64url(random(bytes));
/** Random lowercase hex, for names that must be unique but need not be secret. */
export const randomHex = (random: (bytes: number) => Uint8Array, bytes: number) =>
  Array.from(random(bytes), byte => byte.toString(16).padStart(2, '0')).join('');
