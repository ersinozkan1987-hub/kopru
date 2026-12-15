import { generateKeyPairSync, sign } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { bildirimiDogrula } from '../src/main/imza';

const { publicKey, privateKey } = generateKeyPairSync('ed25519');
const acik = publicKey.export({ type: 'spki', format: 'der' }).subarray(-32).toString('base64');
const yml = `version: 0.1.3
files:
  - url: SYDV Mesaj Setup 0.1.3.exe
    sha512: abc==
    size: 10
path: SYDV Mesaj Setup 0.1.3.exe
sha512: abc==
releaseDate: '2026-12-01T00:00:00.000Z'
`;
const imza = sign(null, Buffer.from(yml), privateKey).toString('base64');

describe('güncelleme imzası', () => {
  it('geçerli imzada sürüm ve özet okunur', () => {
    expect(bildirimiDogrula(yml, imza, acik)).toEqual({ surum: '0.1.3', sha512: 'abc==' });
  });
  it('değiştirilmiş bildirim ya da başka anahtar reddedilir', () => {
    expect(() => bildirimiDogrula(yml.replace('0.1.3', '9.9.9'), imza, acik)).toThrow(/imza/);
    const baska = generateKeyPairSync('ed25519').publicKey.export({ type: 'spki', format: 'der' }).subarray(-32).toString('base64');
    expect(() => bildirimiDogrula(yml, imza, baska)).toThrow(/imza/);
  });
  it('programdaki açık anahtar 32 bayt', async () => {
    const { ACIK_ANAHTAR } = await import('../src/main/imza');
    expect(Buffer.from(ACIK_ANAHTAR, 'base64')).toHaveLength(32);
  });
});
