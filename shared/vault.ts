// Password-protected secret for the static dashboard (dist/auth.json).
//
// The GitHub token is encrypted at deploy time with AES-256-GCM under a key derived from the
// password with PBKDF2-SHA256. The normalised username is bound in as additionalData, so a wrong
// username fails authentication exactly like a wrong password. Uses only WebCrypto
// (globalThis.crypto.subtle), so the same code runs in Node 22 and in the browser.

export interface VaultFile {
  version: 1;
  kdf: 'PBKDF2-SHA256';
  iterations: number;
  /** base64, 16 random bytes */
  salt: string;
  /** base64, 12 random bytes */
  iv: string;
  /** base64 AES-256-GCM output (ciphertext + 16-byte tag) */
  ciphertext: string;
}

export interface VaultSecret {
  token: string;
  owner: string;
  repo: string;
  branch: string;
}

export const DEFAULT_ITERATIONS = 600_000;
const MIN_ITERATIONS = 1_000;
const MAX_ITERATIONS = 10_000_000;

/** Thrown for every decryption failure. Deliberately says nothing about which input was wrong. */
export class VaultError extends Error {
  constructor(message = 'Wrong username or password') {
    super(message);
    this.name = 'VaultError';
  }
}

export function normaliseUsername(username: string): string {
  return username.trim().toLowerCase();
}

function subtle(): SubtleCrypto {
  const s = globalThis.crypto?.subtle;
  if (!s) throw new Error('WebCrypto is not available (needs a secure context: https or localhost).');
  return s;
}

function toB64(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

function fromB64(b64: string): Uint8Array<ArrayBuffer> {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

const enc = (s: string) => new TextEncoder().encode(s);

async function deriveKey(password: string, salt: Uint8Array<ArrayBuffer>, iterations: number): Promise<CryptoKey> {
  const base = await subtle().importKey('raw', enc(password), 'PBKDF2', false, ['deriveKey']);
  return subtle().deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', salt, iterations },
    base,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

function isSecret(v: unknown): v is VaultSecret {
  const o = v as Record<string, unknown> | null;
  return !!o && ['token', 'owner', 'repo', 'branch'].every((k) => typeof o[k] === 'string' && (o[k] as string).length > 0);
}

export async function encryptVault(
  secret: VaultSecret,
  username: string,
  password: string,
  opts: { iterations?: number } = {},
): Promise<VaultFile> {
  if (!isSecret(secret)) throw new Error('encryptVault: token, owner, repo and branch are all required');
  if (!password) throw new Error('encryptVault: password is required');
  const iterations = opts.iterations ?? DEFAULT_ITERATIONS;
  if (!Number.isInteger(iterations) || iterations < MIN_ITERATIONS || iterations > MAX_ITERATIONS)
    throw new Error('encryptVault: iterations out of range');
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveKey(password, salt, iterations);
  const plain = enc(JSON.stringify({ token: secret.token, owner: secret.owner, repo: secret.repo, branch: secret.branch }));
  const ct = await subtle().encrypt(
    { name: 'AES-GCM', iv, additionalData: enc(normaliseUsername(username)) },
    key,
    plain,
  );
  return { version: 1, kdf: 'PBKDF2-SHA256', iterations, salt: toB64(salt), iv: toB64(iv), ciphertext: toB64(new Uint8Array(ct)) };
}

/** Shape check for a fetched auth.json (throws a plain Error: that is a configuration problem, not a wrong password). */
export function parseVaultFile(v: unknown): VaultFile {
  const o = v as Partial<VaultFile> | null;
  if (
    !o ||
    o.version !== 1 ||
    o.kdf !== 'PBKDF2-SHA256' ||
    typeof o.iterations !== 'number' ||
    o.iterations < MIN_ITERATIONS ||
    o.iterations > MAX_ITERATIONS ||
    typeof o.salt !== 'string' ||
    typeof o.iv !== 'string' ||
    typeof o.ciphertext !== 'string'
  )
    throw new Error('auth.json is malformed');
  return o as VaultFile;
}

export async function decryptVault(file: VaultFile, username: string, password: string): Promise<VaultSecret> {
  const f = parseVaultFile(file);
  let plain: ArrayBuffer;
  try {
    const key = await deriveKey(password, fromB64(f.salt), f.iterations);
    plain = await subtle().decrypt(
      { name: 'AES-GCM', iv: fromB64(f.iv), additionalData: enc(normaliseUsername(username)) },
      key,
      fromB64(f.ciphertext),
    );
  } catch {
    throw new VaultError();
  }
  let secret: unknown;
  try {
    secret = JSON.parse(new TextDecoder().decode(plain));
  } catch {
    throw new VaultError();
  }
  if (!isSecret(secret)) throw new VaultError();
  return secret;
}
