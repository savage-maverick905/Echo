// Only a salted PBKDF2-SHA256 verifier is stored, never the PIN itself.
export type PinRec = { salt: string; iter: number; hash: string };

const b64 = (b: Uint8Array) => btoa(String.fromCharCode(...b));
const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

async function derive(pin: string, salt: BufferSource, iterations: number) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(pin), 'PBKDF2', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations }, key, 256));
}

export async function makePin(pin: string): Promise<PinRec> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iter = 210000;
  return { salt: b64(salt), iter, hash: b64(await derive(pin, salt, iter)) };
}

export async function checkPin(pin: string, rec: PinRec) {
  return b64(await derive(pin, unb64(rec.salt), rec.iter)) === rec.hash;
}
