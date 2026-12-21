import { afterEach, describe, expect, it, vi } from 'vitest';
import { IsSirasi, YAVAS_IS_MS } from '../src/main/sira';

afterEach(() => vi.useRealTimers());

/** Çözülmesi testin elinde olan iş. */
function elle() {
  let bitir!: () => void;
  const is = new Promise<void>((r) => (bitir = r));
  return { is: () => is, bitir };
}

describe('IsSirasi (programın iş sırası)', () => {
  it('işler geliş sırasıyla, biri bitmeden öteki başlamadan yürür; sonuçları çağırana döner', async () => {
    const sira = new IsSirasi(() => {});
    const iz: string[] = [];
    const ilk = elle();
    const a = sira.ekle('a', async () => {
      iz.push('a başladı');
      await ilk.is();
      iz.push('a bitti');
      return 1;
    });
    const b = sira.ekle('b', async () => {
      iz.push('b');
      return 2;
    });
    await Promise.resolve();
    expect(iz).toEqual(['a başladı']);
    ilk.bitir();
    expect(await Promise.all([a, b])).toEqual([1, 2]);
    expect(iz).toEqual(['a başladı', 'a bitti', 'b']);
  });

  it('hata veren iş hatasını çağırana verir, sonraki işleri durdurmaz', async () => {
    const sira = new IsSirasi(() => {});
    const a = sira.ekle('a', async () => {
      throw new Error('olmadı');
    });
    const b = sira.ekle('b', async () => 'sürdü');
    await expect(a).rejects.toThrow('olmadı');
    expect(await b).toBe('sürdü');
  });

  it('kısa süren işler günlüğe yazılmaz', async () => {
    const gunluk: string[] = [];
    const sira = new IsSirasi((m) => gunluk.push(m));
    await Promise.all([sira.ekle('a', async () => {}), sira.ekle('b', async () => {})]);
    expect(gunluk).toEqual([]);
  });

  it('uzayan iş daha sürerken adıyla ve arkasında bekleyenlerin sayısıyla yazılır; bitince ne kadar sürdüğü yazılır', async () => {
    vi.useFakeTimers();
    const gunluk: string[] = [];
    const sira = new IsSirasi((m) => gunluk.push(m));
    const takilan = elle();
    const a = sira.ekle('gönderim', takilan.is);
    void sira.ekle('sunucu mesajı (gonderildi)', async () => {});
    void sira.ekle('zarflar', async () => {});
    await vi.advanceTimersByTimeAsync(YAVAS_IS_MS - 1);
    expect(gunluk).toEqual([]);
    await vi.advanceTimersByTimeAsync(1);
    expect(gunluk).toHaveLength(1);
    expect(gunluk[0]).toMatch(/^sıra bekliyor: "gönderim" 10 sn'dir sürüyor; arkasında 2 iş; açık: .+/);
    await vi.advanceTimersByTimeAsync(21_000);
    takilan.bitir();
    await a;
    await vi.advanceTimersByTimeAsync(0);
    expect(gunluk[1]).toBe('sıra açıldı: "gönderim" 31 sn sürdü');
    // Arkasında bekleyenler için tek satır: her iş ayrı satır açmaz.
    expect(gunluk.slice(2)).toEqual(['sıra birikti: "sunucu mesajı (gonderildi)" 31 sn bekledi; arkasında 1 iş']);
  });

  it('işler tek tek kısa ama sıra birikmişse bekleme aralıkla bir kez yazılır', async () => {
    vi.useFakeTimers();
    const gunluk: string[] = [];
    const sira = new IsSirasi((m) => gunluk.push(m));
    // Her biri 4 saniye süren 8 iş: hiçbiri eşiği aşmaz, ama sıranın sonu 28 saniye bekler.
    const isler = Array.from({ length: 8 }, (_, i) => sira.ekle(`iş ${i + 1}`, () => new Promise<void>((r) => setTimeout(r, 4000))));
    await vi.advanceTimersByTimeAsync(32_000);
    await Promise.all(isler);
    expect(gunluk).toEqual(['sıra birikti: "iş 4" 12 sn bekledi; arkasında 4 iş', 'sıra birikti: "iş 7" 24 sn bekledi; arkasında 1 iş']);
  });
});
