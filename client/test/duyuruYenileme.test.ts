import { describe, expect, it } from 'vitest';
import type { Duyuru } from '@sydv/shared';
import { okunmamisDuyurular, okunmamisUygula } from '../src/ortak';
import { tekUcus } from '../src/renderer/src/duyuruYenileme';

const duyuru = (id: number, okundu: boolean) => ({ id, okundu }) as Duyuru;

describe('okunmamış duyurular', () => {
  it('listeden kurulur: yalnızca okunmamışların kimlikleri', () => {
    expect([...okunmamisDuyurular([duyuru(1, true), duyuru(2, false), duyuru(3, false)])]).toEqual([2, 3]);
    expect(okunmamisDuyurular([]).size).toBe(0);
  });

  it('olay yeni duyuruyu ekler, okunanı ve kaldırılanı düşürür', () => {
    let s = okunmamisDuyurular([duyuru(2, false)]);
    s = okunmamisUygula(s, { okunmamis: 5 });
    expect([...s]).toEqual([2, 5]);
    s = okunmamisUygula(s, { okunan: [2, 9] });
    expect([...s]).toEqual([5]);
    s = okunmamisUygula(s, { okunan: [5] });
    expect(s.size).toBe(0);
  });

  it('değişen bir şey yoksa aynı küme döner: yinelenen ya da etkisiz olay pencereyi yeniden çizdirmez', () => {
    const s = okunmamisDuyurular([duyuru(2, false)]);
    expect(okunmamisUygula(s, {})).toBe(s);
    expect(okunmamisUygula(s, { okunmamis: 2 })).toBe(s);
    expect(okunmamisUygula(s, { okunan: [7] })).toBe(s);
    expect(okunmamisUygula(s, { okunan: [] })).toBe(s);
  });
});

describe('tek uçuş', () => {
  /** Elle bitirilen iş: her çalışma `bitir()` çağrılana dek sürer. */
  function is() {
    const bekleyenler: { ok: () => void; hata: (e: Error) => void }[] = [];
    let baslayan = 0;
    const calis = () => (baslayan++, new Promise<void>((ok, hata) => bekleyenler.push({ ok, hata })));
    const sira = () => new Promise<void>((r) => setTimeout(r));
    return {
      calis,
      baslayan: () => baslayan,
      bitir: async () => (bekleyenler.shift()!.ok(), await sira()),
      boz: async () => (bekleyenler.shift()!.hata(new Error('ağ yok')), await sira()),
    };
  }

  it('sürerken yeniden istenirse yeni istek açılmaz; bitince bir kez daha çalışır ve herkes sonuncuyu bekler', async () => {
    const i = is();
    const yenile = tekUcus(i.calis);
    let bitti = 0;
    const sozler = [yenile(), yenile(), yenile()];
    for (const s of sozler) void s.then(() => bitti++);
    expect(i.baslayan()).toBe(1);
    await i.bitir();
    // Üç istek tek yinelemeye iner; yineleme bitmeden kimse bitti sayılmaz.
    expect(i.baslayan()).toBe(2);
    expect(bitti).toBe(0);
    await i.bitir();
    expect(i.baslayan()).toBe(2);
    expect(bitti).toBe(3);
    // Boştayken yeni çağrı yeniden çalıştırır.
    void yenile();
    expect(i.baslayan()).toBe(3);
    await i.bitir();
  });

  it('"sürüyorsa yine": boştayken bir şey yapmaz, sürerken bitince yineletir', async () => {
    const i = is();
    const yenile = tekUcus(i.calis);
    yenile.suruyorsaYine();
    expect(i.baslayan()).toBe(0);
    void yenile();
    yenile.suruyorsaYine();
    await i.bitir();
    expect(i.baslayan()).toBe(2);
    await i.bitir();
    expect(i.baslayan()).toBe(2);
  });

  it('hata çağırana ulaşır; sonraki çağrı yeniden dener', async () => {
    const i = is();
    const yenile = tekUcus(i.calis);
    const beklenen = expect(yenile()).rejects.toThrow('ağ yok');
    await i.boz();
    await beklenen;
    const sonra = yenile();
    expect(i.baslayan()).toBe(2);
    await i.bitir();
    await expect(sonra).resolves.toBeUndefined();
  });
});
