const hex = (b: ArrayBuffer | Uint8Array) => Array.from(new Uint8Array(b as ArrayBuffer), (x) => x.toString(16).padStart(2, '0')).join('')

async function derive(pin: string, salt: string): Promise<string> {
  const enc = new TextEncoder()
  const k = await crypto.subtle.importKey('raw', enc.encode(pin), 'PBKDF2', false, ['deriveBits'])
  return hex(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: enc.encode(salt), iterations: 200_000 }, k, 256))
}

export const validPin = (p: string) => /^\d{4,8}$/.test(p)

export async function makePin(pin: string) {
  const salt = hex(crypto.getRandomValues(new Uint8Array(16)))
  return { salt, hash: await derive(pin, salt) }
}

export const checkPin = async (pin: string, saved: { salt: string; hash: string }) => (await derive(pin, saved.salt)) === saved.hash
