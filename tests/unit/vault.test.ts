import { describe, expect, it } from 'vitest';
import { decryptVault, encryptVault, parseVaultFile, VaultError, type VaultFile } from '../../shared/vault.ts';

const SECRET = { token: 'github_pat_UNITTEST_abc123XYZ', owner: 'GabFarrugia99', repo: 'jt', branch: 'main' };
const PASSWORD = 'correct horse battery staple';
const FAST = { iterations: 1_000 };

describe('vault', () => {
  it('round-trips with the default 600k iterations and the expected file shape', async () => {
    const file = await encryptVault(SECRET, 'lisinda', PASSWORD);
    expect(file).toMatchObject({ version: 1, kdf: 'PBKDF2-SHA256', iterations: 600_000 });
    expect(atob(file.salt)).toHaveLength(16);
    expect(atob(file.iv)).toHaveLength(12);
    expect(await decryptVault(file, 'lisinda', PASSWORD)).toEqual(SECRET);
  });

  it('normalises the username (trim + lower case) but not the password', async () => {
    const file = await encryptVault(SECRET, 'lisinda', PASSWORD, FAST);
    expect(await decryptVault(file, '  Lisinda ', PASSWORD)).toEqual(SECRET);
    await expect(decryptVault(file, 'lisinda', ` ${PASSWORD}`)).rejects.toBeInstanceOf(VaultError);
  });

  it('fails on a wrong password', async () => {
    const file = await encryptVault(SECRET, 'lisinda', PASSWORD, FAST);
    await expect(decryptVault(file, 'lisinda', 'wrong')).rejects.toThrow('Wrong username or password');
  });

  it('fails on a wrong username', async () => {
    const file = await encryptVault(SECRET, 'lisinda', PASSWORD, FAST);
    await expect(decryptVault(file, 'someone', PASSWORD)).rejects.toBeInstanceOf(VaultError);
  });

  it('fails when the ciphertext, iv or salt is tampered with', async () => {
    const file = await encryptVault(SECRET, 'lisinda', PASSWORD, FAST);
    const flip = (b64: string) => {
      const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
      bytes[0]! ^= 1;
      return btoa(String.fromCharCode(...bytes));
    };
    for (const k of ['ciphertext', 'iv', 'salt'] as const) {
      const bad: VaultFile = { ...file, [k]: flip(file[k]) };
      await expect(decryptVault(bad, 'lisinda', PASSWORD)).rejects.toBeInstanceOf(VaultError);
    }
    await expect(decryptVault({ ...file, iterations: 1_001 }, 'lisinda', PASSWORD)).rejects.toBeInstanceOf(VaultError);
  });

  it('never contains the token or the password, and uses fresh salt/iv each time', async () => {
    const a = await encryptVault(SECRET, 'lisinda', PASSWORD, FAST);
    const b = await encryptVault(SECRET, 'lisinda', PASSWORD, FAST);
    const text = JSON.stringify(a);
    for (const s of [SECRET.token, 'UNITTEST', PASSWORD, 'lisinda', SECRET.owner]) expect(text).not.toContain(s);
    expect(a.salt).not.toBe(b.salt);
    expect(a.iv).not.toBe(b.iv);
    expect(a.ciphertext).not.toBe(b.ciphertext);
  });

  it('rejects malformed files and silly iteration counts', () => {
    expect(() => parseVaultFile({ version: 1 })).toThrow('malformed');
    expect(() => parseVaultFile(null)).toThrow('malformed');
    expect(() =>
      parseVaultFile({ version: 1, kdf: 'PBKDF2-SHA256', iterations: 1e9, salt: '', iv: '', ciphertext: '' }),
    ).toThrow('malformed');
  });
});
