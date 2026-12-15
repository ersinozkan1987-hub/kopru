import { randomBytes } from 'node:crypto';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  dosyaCoz,
  dosyaSifrele,
  guvenlikNumarasi,
  hazir,
  yerelAnahtarUret,
  yerelCoz,
  yerelSifrele,
} from '../src/main/kripto';

let dizin = '';
beforeAll(async () => {
  await hazir;
  dizin = await mkdtemp(join(tmpdir(), 'sydv-kripto-'));
});
afterAll(() => rm(dizin, { recursive: true, force: true }));

describe('dosya', () => {
  for (const [ad, boyut] of [
    ['boş', 0],
    ['tam parça katı', 128 * 1024],
    ['50 MB', 50 * 1024 * 1024 + 123],
  ] as const) {
    it(`${ad} dosyayı şifreleyip çözer`, async () => {
      const kaynak = join(dizin, `${ad}.bin`);
      const veri = randomBytes(boyut);
      await writeFile(kaynak, veri);
      const sifreli = `${kaynak}.enc`;
      const bilgi = await dosyaSifrele(kaynak, sifreli);
      expect(bilgi.boyut).toBe(boyut);
      const cozulmus = `${kaynak}.dec`;
      await dosyaCoz(sifreli, cozulmus, bilgi.anahtar, bilgi.sha256);
      expect((await readFile(cozulmus)).equals(veri)).toBe(true);
    }, 60_000);
  }

  it('bozulmuş ya da kırpılmış dosyayı reddeder', async () => {
    const kaynak = join(dizin, 'k.bin');
    await writeFile(kaynak, randomBytes(200_000));
    const sifreli = join(dizin, 'k.enc');
    const bilgi = await dosyaSifrele(kaynak, sifreli);
    const s = await readFile(sifreli);
    s[1000]! ^= 1;
    await writeFile(join(dizin, 'bozuk.enc'), s);
    await expect(dosyaCoz(join(dizin, 'bozuk.enc'), join(dizin, 'x'), bilgi.anahtar, bilgi.sha256)).rejects.toThrow();
    await writeFile(join(dizin, 'kirpik.enc'), (await readFile(sifreli)).subarray(0, 70_000));
    await expect(dosyaCoz(join(dizin, 'kirpik.enc'), join(dizin, 'y'), bilgi.anahtar, bilgi.sha256)).rejects.toThrow();
  });
});

describe('yerel ve güvenlik numarası', () => {
  it('yerel şifreleme gidiş-dönüş', () => {
    const k = yerelAnahtarUret();
    expect(yerelCoz(yerelSifrele('gizli ğüş', k), k)).toBe('gizli ğüş');
  });

  it('yerel şifrelemede her satırın nonce değeri ayrıdır (24 bayt)', () => {
    const k = yerelAnahtarUret();
    const nonceler = Array.from({ length: 200 }, () => yerelSifrele('aynı yazı', k).split('.')[0]!);
    expect(new Set(nonceler).size).toBe(200);
    for (const n of nonceler) expect(Buffer.from(n, 'base64')).toHaveLength(24);
  });

  it('güvenlik numarası iki tarafta aynı, anahtar değişince farklı', () => {
    const a = { id: 1, ed: ['x', 'y'] };
    const b = { id: 2, ed: ['z'] };
    const n = guvenlikNumarasi(a, b);
    expect(n).toMatch(/^(\d{5} ){11}\d{5}$/);
    expect(guvenlikNumarasi(b, { id: 1, ed: ['y', 'x'] })).toBe(n);
    expect(guvenlikNumarasi(a, { id: 2, ed: ['w'] })).not.toBe(n);
  });
});
