import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { atomikYaz, kilitliyseYineDene } from '../src/main/atomik';

const dizinler: string[] = [];
afterAll(() => Promise.all(dizinler.map((d) => rm(d, { recursive: true, force: true }))));

describe('atomik yazma', () => {
  it('içeriği yazar, eskisinin üzerine geçer ve geçici dosya bırakmaz', async () => {
    const d = await mkdtemp(join(tmpdir(), 'sydv-atomik-'));
    dizinler.push(d);
    const yol = join(d, 'alt', 'durum.bin');
    await atomikYaz(yol, 'bir');
    await atomikYaz(yol, 'iki');
    expect(await readFile(yol, 'utf8')).toBe('iki');
    expect(await readdir(join(d, 'alt'))).toEqual(['durum.bin']);
  });

  it('geçici kilit hatasında yeniden dener, başka hatayı hemen fırlatır', async () => {
    let n = 0;
    const kilitli = Object.assign(new Error('kilitli'), { code: 'EBUSY' });
    expect(await kilitliyseYineDene(async () => (++n < 3 ? Promise.reject(kilitli) : 'tamam'))).toBe('tamam');
    expect(n).toBe(3);
    n = 0;
    await expect(kilitliyseYineDene(async () => (n++, Promise.reject(new Error('başka'))))).rejects.toThrow('başka');
    expect(n).toBe(1);
  });
});
