import { describe, expect, it } from 'vitest';
import { ilkOkunmamis, okunmamisToplami, type GecmisKayit } from '../src/ortak';

const mesaj = (mesaj_id: string, yon: GecmisKayit['yon']): GecmisKayit => ({ mesaj_id, yon, zaman: '2026-12-16T10:00:00.000Z', durum: 'gonderildi' });

describe('okunmamış toplamı', () => {
  it('sohbetlerin okunmamışlarını toplar; sessize alınan sohbet sayılmaz', () => {
    expect(okunmamisToplami({ okunmamis: {}, sessiz: [] })).toBe(0);
    expect(okunmamisToplami({ okunmamis: { 7: 2, [-3]: 1 }, sessiz: [] })).toBe(3);
    // 7: sessizdeki kişi; -3: grup.
    expect(okunmamisToplami({ okunmamis: { 7: 4, [-3]: 1 }, sessiz: [7] })).toBe(1);
    expect(okunmamisToplami({ okunmamis: { 7: 4, [-3]: 1 }, sessiz: [7, -3] })).toBe(0);
  });
});

describe('"Yeni mesajlar" çizgisinin yeri', () => {
  const gecmis = [mesaj('a', 'gelen'), mesaj('b', 'giden'), mesaj('c', 'gelen'), mesaj('d', 'bilgi'), mesaj('e', 'gelen')];

  it('okunmamış yoksa çizgi yoktur', () => {
    expect(ilkOkunmamis(gecmis, 0)).toBeNull();
    expect(ilkOkunmamis([], 3)).toBeNull();
  });

  it('sondaki okunmamış gelen mesajların en eskisini verir; giden ve bilgi satırları sayılmaz', () => {
    expect(ilkOkunmamis(gecmis, 1)).toBe('e');
    expect(ilkOkunmamis(gecmis, 2)).toBe('c');
    expect(ilkOkunmamis(gecmis, 3)).toBe('a');
  });

  it('geçmişte o kadar gelen mesaj kalmadıysa bulunabilen en eskisini verir', () => {
    expect(ilkOkunmamis(gecmis, 9)).toBe('a');
    expect(ilkOkunmamis([mesaj('x', 'giden')], 2)).toBeNull();
  });
});
