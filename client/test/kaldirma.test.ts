import { describe, expect, it } from 'vitest';
import { ONAYCI_GUN, YETKISIZ, type Cihazim, type Yetki } from '@sydv/shared';
import { kaldirmaBilgisi, type KaldiranHesap } from '../src/kaldirma';

const SIMDI = Date.parse('2026-12-21T12:00:00Z');
const once = (gun: number) => new Date(SIMDI - gun * 24 * 60 * 60 * 1000).toISOString();
const cihaz = (c: Partial<Cihazim> & Pick<Cihazim, 'id' | 'ad'>): Cihazim => ({
  olusturma: once(100),
  son_gorulme: once(0),
  bu: false,
  bagli: false,
  etkin: false,
  ...c,
});
const BU = cihaz({ id: 1, ad: 'IS-PC', bu: true, bagli: true, etkin: true });
const ILCE = { ad: 'ÇAYIROVA', il: 'KOCAELİ' };
const MERKEZ = { ad: 'KOCAELİ', il: 'KOCAELİ' };
const hesap = (h: Partial<KaldiranHesap> = {}): KaldiranHesap => ({ mudur: false, yetki: YETKISIZ, vakif: ILCE, ...h });
const GENEL: Yetki = { kurucu: false, duyuru: true, uyelik: true, iller: null };

describe('kaldirmaBilgisi', () => {
  it('son bilgisayar: geçmiş geri gelmez, üyenin girişini müdür onaylar', () => {
    expect(kaldirmaBilgisi(hesap(), [BU], SIMDI)).toEqual({ bilinmiyor: false, onayci: null, son: true, karar: 'mudur', yetki: null });
  });

  it('öteki bilgisayar yakında görüldüyse ya da bağlıysa girişi o onaylar; yetki düşmez', () => {
    const ev = cihaz({ id: 2, ad: 'EV-DIZUSTU', son_gorulme: once(ONAYCI_GUN - 1) });
    expect(kaldirmaBilgisi(hesap({ yetki: GENEL }), [BU, ev], SIMDI)).toMatchObject({ onayci: 'EV-DIZUSTU', son: false, yetki: null });
    const eskiAmaBagli = cihaz({ id: 3, ad: 'ESKI', son_gorulme: once(40), bagli: true });
    expect(kaldirmaBilgisi(hesap(), [BU, eskiAmaBagli], SIMDI).onayci).toBe('ESKI');
  });

  it('birden çok onaylayabilen bilgisayarda Köprü’nün en son kullanıldığı seçilir', () => {
    const a = cihaz({ id: 2, ad: 'A', son_gorulme: once(1) });
    const b = cihaz({ id: 3, ad: 'B', son_gorulme: once(3), etkin: true });
    const c = cihaz({ id: 4, ad: 'C', son_gorulme: once(0.5) });
    expect(kaldirmaBilgisi(hesap(), [BU, a, b, c], SIMDI).onayci).toBe('B');
    expect(kaldirmaBilgisi(hesap(), [BU, a, c], SIMDI).onayci).toBe('C');
  });

  it(`${ONAYCI_GUN} günden uzun görülmeyen öteki bilgisayar onaylayamaz ama hesap orada açık: son bilgisayar sayılmaz`, () => {
    const eski = cihaz({ id: 2, ad: 'EV', son_gorulme: once(ONAYCI_GUN + 1) });
    expect(kaldirmaBilgisi(hesap(), [BU, eski], SIMDI)).toMatchObject({ onayci: null, son: false, karar: 'mudur' });
    expect(kaldirmaBilgisi(hesap(), [BU, cihaz({ id: 3, ad: 'HIC', son_gorulme: null })], SIMDI)).toMatchObject({ onayci: null, son: false });
  });

  it('öteki bilgisayarlar sorulamadıysa bilinmiyor: son bilgisayar da onaylayan da söylenmez', () => {
    expect(kaldirmaBilgisi(hesap(), null, SIMDI)).toEqual({ bilinmiyor: true, onayci: null, son: false, karar: 'mudur', yetki: null });
  });

  it('müdürün ve yöneticinin girişine Köprü yönetimi, kurucununkine yalnızca sunucu karar verir', () => {
    expect(kaldirmaBilgisi(hesap({ mudur: true }), [BU], SIMDI)).toMatchObject({ karar: 'yonetim', yetki: null });
    // Vakıf sorumlusunun başvurusuna da Köprü yönetimi karar verir; sorumluluk yeni bilgisayara geçmez.
    expect(kaldirmaBilgisi(hesap({ vakif_sorumlusu: true }), [BU], SIMDI)).toMatchObject({ karar: 'yonetim', yetki: 'Vakıf sorumlusu' });
    expect(kaldirmaBilgisi(hesap({ vakif_sorumlusu: true, yetki: GENEL }), [BU], SIMDI).yetki).toBe('Genel yönetici');
    const duyuru: Yetki = { kurucu: false, duyuru: true, uyelik: false, iller: null };
    expect(kaldirmaBilgisi(hesap({ yetki: duyuru }), [BU], SIMDI)).toMatchObject({ karar: 'yonetim', yetki: 'Duyuru sorumlusu' });
    // Deniz: Çayırova müdürü ve genel yönetici.
    expect(kaldirmaBilgisi(hesap({ mudur: true, yetki: GENEL }), [BU], SIMDI)).toMatchObject({ karar: 'yonetim', yetki: 'Genel yönetici' });
    expect(kaldirmaBilgisi(hesap({ yetki: { ...GENEL, kurucu: true } }), [BU], SIMDI)).toMatchObject({ karar: 'sunucu', yetki: 'Kurucu' });
  });

  it('il merkezi müdürünün il sorumluluğu müdürlükle gelir, düşmez; ayrıca atanmış yetki düşer', () => {
    const ilSorumlusu: Yetki = { kurucu: false, duyuru: true, uyelik: true, iller: ['KOCAELİ'] };
    expect(kaldirmaBilgisi(hesap({ mudur: true, vakif: MERKEZ, yetki: ilSorumlusu }), [BU], SIMDI)).toMatchObject({ karar: 'yonetim', yetki: null });
    const ikiIl: Yetki = { ...ilSorumlusu, iller: ['SAKARYA', 'KOCAELİ'] };
    expect(kaldirmaBilgisi(hesap({ mudur: true, vakif: MERKEZ, yetki: ikiIl }), [BU], SIMDI).yetki).toBe('İl sorumlusu');
    expect(kaldirmaBilgisi(hesap({ mudur: true, vakif: MERKEZ, yetki: GENEL }), [BU], SIMDI).yetki).toBe('Genel yönetici');
    // İlçe vakfının müdürü il sorumlusu yapılmışsa o yetki müdürlükle gelmez: düşer.
    expect(kaldirmaBilgisi(hesap({ mudur: true, yetki: ilSorumlusu }), [BU], SIMDI).yetki).toBe('İl sorumlusu');
  });

  it('yetkiden önceki sürümün sakladığı profilde yetki yoktur; hesap bilinmiyorsa üye sayılır', () => {
    const { yetki: _, ...eski } = hesap({ mudur: true });
    expect(kaldirmaBilgisi(eski, [BU], SIMDI)).toMatchObject({ karar: 'yonetim', yetki: null });
    expect(kaldirmaBilgisi(null, [BU], SIMDI)).toMatchObject({ karar: 'mudur', yetki: null, son: true });
  });
});
