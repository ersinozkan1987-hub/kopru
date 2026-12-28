import { describe, expect, it } from 'vitest';
import type { Grup, ListeKisi } from '@sydv/shared';
import { KisiDeposu } from '../src/main/kisiDeposu';

const z = (dk: number) => new Date(Date.UTC(2026, 0, 1, 10, dk)).toISOString();
const mesaj = { mesaj_id: 'a', yon: 'giden' as const, zaman: z(1), durum: 'gonderildi' as const, metin: 'Rapor hazır' };

describe('sohbet sırası', () => {
  it('son mesajın zamanına göredir; özeti olmayanlar sonda, kendi sırasıyla kalır', () => {
    const d = new KisiDeposu();
    // Dosyaların değişme zamanına göre gelen sıra: geçmiş aktarımından sonra tersine dönmüştür.
    d.yenidenKur([], [1, 8, 2, 9, 3]);
    for (const id of [1, 2, 3]) d.ozetAyarla(id, { mesaj: { ...mesaj, zaman: z(id) } });
    expect(d.sohbetleriSirala()).toEqual([3, 2, 1, 8, 9]);
    expect(d.liste().sohbetler).toEqual([3, 2, 1, 8, 9]);
  });
});

describe('okunmamış sayısı', () => {
  it('engellenen kişininki sayılmaz, engel kalkınca geri gelir; bilgisi gelmemiş kişi ve grup sayılır', () => {
    const d = new KisiDeposu();
    d.ayarla({ id: 7, engelli: true } as ListeKisi);
    d.okunmamisAyarla(7, 2);
    d.okunmamisAyarla(8, 1);
    d.okunmamisAyarla(-3, 4);
    expect(d.liste().okunmamis).toEqual({ 8: 1, [-3]: 4 });
    expect(d.okunmamisOlanlar()).toEqual([7, 8, -3]);
    d.ayarla({ id: 7, engelli: false } as ListeKisi);
    expect(d.liste().okunmamis).toEqual({ 7: 2, 8: 1, [-3]: 4 });
  });
});

describe('çoklu sohbetin üyeleri', () => {
  const grup = (id: number, uye_sayisi: number, coklu = true) => ({ id, ad: `g${id}`, vakif: false, coklu, yonetici: false, uye_sayisi }) as Grup;
  const [ali, elif, can] = [1, 2, 3].map((id) => ({ id, ad: ['Ali', 'Elif', 'Can'][id - 1]!, soyad: 'Deneme' })) as [ListeKisi, ListeKisi, ListeKisi];

  it('ilk öğrenişte kimse katılmış sayılmaz; sonra katılan ve ayrılan adıyla bildirilir, aynı liste yeniden gelince bildirilmez', () => {
    const d = new KisiDeposu();
    d.gruplariAyarla([grup(5, 2)]);
    expect(d.uyesiDegisenCoklular()).toEqual([5]);
    expect(d.cokluUyeleriAyarla(5, [ali, elif])).toEqual({ katilan: [], ayrilan: [] });
    expect(d.uyesiDegisenCoklular()).toEqual([]);
    expect(d.cokluUyeleriAyarla(5, [ali, can])).toEqual({ katilan: ['Can Deneme'], ayrilan: ['Elif Deneme'] });
    expect(d.cokluUyeleriAyarla(5, [ali, can])).toEqual({ katilan: [], ayrilan: [] });
  });

  it('bilinen üyeler saklanıp geri yüklenir; yalnızca sayısı değişen çoklu sohbet yeniden sorulur, öteki gruplar hiç sorulmaz', () => {
    const d = new KisiDeposu();
    d.gruplariAyarla([grup(5, 2), grup(6, 2)]);
    d.cokluUyeleriAyarla(5, [ali, elif]);
    d.cokluUyeleriAyarla(6, [ali, elif]);
    const y = new KisiDeposu();
    y.gruplariAyarla([grup(5, 1), grup(6, 2), grup(7, 4, false)]);
    y.cokluUyeleriAl(d.cokluUyeleriVer());
    expect(y.uyesiDegisenCoklular()).toEqual([5]);
    expect(y.cokluUyeleriAyarla(5, [ali])).toEqual({ katilan: [], ayrilan: ['Elif Deneme'] });
  });

  it('çıktığım sohbete yeniden eklenince yokken olan değişiklikler şimdi olmuş gibi yazılmaz', () => {
    const d = new KisiDeposu();
    d.gruplariAyarla([grup(5, 2)]);
    d.cokluUyeleriAyarla(5, [ali, elif]);
    d.gruplariAyarla([]);
    d.gruplariAyarla([grup(5, 2)]);
    expect(d.cokluUyeleriAyarla(5, [ali, can])).toEqual({ katilan: [], ayrilan: [] });
  });
});

describe('listedeki satır', () => {
  it('grupta ifadeyi bırakanın adı bilinmiyorsa kişi istenir, öğrenilince satıra yazılır', () => {
    const d = new KisiDeposu();
    d.ozetAyarla(-3, { mesaj, ifade: { mesaj, kim: '7', ifade: '👍' } });
    d.ozetAyarla(5, { mesaj, ifade: { mesaj, kim: 'karsi', ifade: '👍' } });
    d.ozetAyarla(6, { mesaj, ifade: { mesaj, kim: 'ben', ifade: '🙏' } });
    expect(d.liste().ozetler[-3]!.metin).toBe('Bir üye 👍 bıraktı: Rapor hazır');
    expect(d.adsizlar()).toEqual([7]);
    d.ayarla({ id: 7, ad: 'Elif' } as ListeKisi);
    expect(d.liste().ozetler[-3]).toEqual({ metin: 'Elif 👍 bıraktı: Rapor hazır', zaman: z(1), giden: false });
    expect(d.adsizlar()).toEqual([]);
    expect(d.liste().ozetler[6]!.metin).toBe('Siz 🙏 bıraktınız: Rapor hazır');
  });
});
