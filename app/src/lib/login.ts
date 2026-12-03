// Simple login check. NOT access control: the data it "protects" is published in data.json.
// The expected username and the SHA-256 of the password are injected at build time from
// data/config.json (see vite.config.ts); change them with `npm run set-password`.

declare const __LOGIN__: { username: string; passwordSha256: string } | null;

export function normaliseUsername(u: string): string {
  return u.trim().toLowerCase();
}

export async function sha256Hex(text: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export async function checkLogin(
  username: string,
  password: string,
  expected: { username: string; passwordSha256: string } | null = typeof __LOGIN__ === "undefined" ? null : __LOGIN__,
): Promise<boolean> {
  if (!expected) return false;
  const hash = await sha256Hex(password);
  return normaliseUsername(username) === normaliseUsername(expected.username) && hash === expected.passwordSha256;
}
