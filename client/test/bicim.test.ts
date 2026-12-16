import { describe, expect, it } from 'vitest';
import {
  baglantiParcalari,
  bicimle,
  bulunanParcalar,
  gunAnahtari,
  gunAyYaz,
  gunEtiketi,
  gunKisaAyYaz,
  haftaGunuYaz,
  kalinYap,
  katla,
  listeYap,
  saatYaz,
  satirIci,
} from '../src/renderer/src/bicim';

describe('sohbette arama', () => {
  it('Türkçe harf ve büyük-küçük farkı gözetilmez; uzunluk korunur', () => {
    expect(katla('İŞ IŞIK Çağrı ÖĞÜT')).toBe('is isik cagri ogut');
    for (const s of ['İstanbul', 'ışık', 'Iğdır 👍 Âşık']) expect(katla(s)).toHaveLength(s.length);
  });

  it('bulunan yerler asıl yazısıyla işaretlenir', () => {
    expect(bulunanParcalar('Raporu ve RAPORDAKİ', katla('rapor'))).toEqual([
      { m: 'Rapor', bulunan: true },
      { m: 'u ve ' },
      { m: 'RAPOR', bulunan: true },
      { m: 'DAKİ' },
    ]);
    expect(bulunanParcalar('Iğdır’a gidiş', katla('igdir'))).toEqual([{ m: 'Iğdır', bulunan: true }, { m: '’a gidiş' }]);
    expect(bulunanParcalar('👍 tamam', 'tamam')).toEqual([{ m: '👍 ' }, { m: 'tamam', bulunan: true }]);
    expect(bulunanParcalar('abc', '')).toEqual([{ m: 'abc' }]);
    expect(bulunanParcalar('abc', 'x')).toEqual([{ m: 'abc' }]);
  });
});

describe('mesajdaki bağlantılar', () => {
  it('http(s) adreslerini ayırır; cümle sonundaki noktalama adrese girmez', () => {
    expect(baglantiParcalari('Form burada: https://ornek.gov.tr/form?no=5. Bakar mısın?')).toEqual([
      { m: 'Form burada: ' },
      { m: 'https://ornek.gov.tr/form?no=5', bag: true },
      { m: '. Bakar mısın?' },
    ]);
    expect(baglantiParcalari('http://a.tr ve https://b.tr')).toEqual([{ m: 'http://a.tr', bag: true }, { m: ' ve ' }, { m: 'https://b.tr', bag: true }]);
    expect(baglantiParcalari('')).toEqual([]);
  });

  it('şemasız adres, başka şemalar ve duyuru biçimi bağlantıya ya da kalına dönmez', () => {
    const duz = 'www.ornek.com, javascript:alert(1), file:///C:/x ve **kalın**';
    expect(baglantiParcalari(duz)).toEqual([{ m: duz }]);
  });
});

describe('duyuru biçimi', () => {
  it('kalın ve bağlantıyı ayırır; cümle sonundaki noktalama adrese girmez', () => {
    expect(satirIci('Düz **önemli** yazı')).toEqual([{ m: 'Düz ' }, { m: 'önemli', kalin: true }, { m: ' yazı' }]);
    expect(satirIci('Bkz. https://ornek.gov.tr/a?b=1).')).toEqual([{ m: 'Bkz. ' }, { m: 'https://ornek.gov.tr/a?b=1', bag: true }, { m: ').' }]);
    expect(satirIci('**https://a.tr**')).toEqual([{ m: 'https://a.tr', kalin: true, bag: true }]);
    // Kapanmayan ya da boş yıldızlar olduğu gibi kalır; javascript: gibi adresler bağlantı olmaz.
    expect(satirIci('2 ** 3 ve **** ile javascript:alert(1)')).toEqual([{ m: '2 ** 3 ve **** ile javascript:alert(1)' }]);
  });

  it('maddeleri ve numaralı listeyi bloklara ayırır', () => {
    expect(bicimle('Gündem:\n\n- Bir\n- **İki**\n\n1. Önce\n2) Sonra\nSon söz')).toEqual([
      { t: 'p', satirlar: [[{ m: 'Gündem:' }]] },
      { t: 'ul', maddeler: [[{ m: 'Bir' }], [{ m: 'İki', kalin: true }]] },
      { t: 'ol', maddeler: [[{ m: 'Önce' }], [{ m: 'Sonra' }]] },
      { t: 'p', satirlar: [[{ m: 'Son söz' }]] },
    ]);
    // Paragraf içindeki boş satır korunur; tire ile başlayıp boşluksuz devam eden satır liste değildir.
    expect(bicimle('a\n\nb\n-5 derece')).toEqual([{ t: 'p', satirlar: [[{ m: 'a' }], [], [{ m: 'b' }], [{ m: '-5 derece' }]] }]);
  });

  it('yazma kutusu yardımcıları', () => {
    expect(kalinYap('bir iki', 4, 7)).toEqual({ metin: 'bir **iki**', bas: 6, son: 9 });
    expect(kalinYap('ab', 1, 1)).toEqual({ metin: 'a****b', bas: 3, son: 3 });
    expect(listeYap('a\nb\nc', 2, 5).metin).toBe('a\n- b\n- c');
    expect(listeYap('- a\nb', 0, 5).metin).toBe('- a\n- b');
    expect(listeYap('- a\n- b', 0, 7).metin).toBe('a\nb');
  });
});

describe('tarih ve saat', () => {
  // Yerel saatle kurulur; sonuç bilgisayarın saat diliminden bağımsızdır.
  const t = new Date(2026, 11, 5, 9, 7);

  it('bir kez kurulan biçimleyiciler seçenekli toLocale* ile aynı yazıyı verir', () => {
    expect(saatYaz(t)).toBe(t.toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' }));
    expect(saatYaz(t)).toBe('09:07');
    expect(gunAyYaz(t)).toBe('5 Aralık');
    expect(gunKisaAyYaz(t)).toBe(t.toLocaleDateString('tr-TR', { day: 'numeric', month: 'short' }));
    expect(haftaGunuYaz(t)).toBe(t.toLocaleDateString('tr-TR', { weekday: 'short' }));
  });

  it('gün çipi: bugün, dün, bu yıl ve başka yıl; gece yarısını ve ay başını doğru geçer', () => {
    const simdi = new Date(2026, 11, 1, 0, 5);
    expect(gunEtiketi(new Date(2026, 11, 1, 0, 1), simdi)).toBe('Bugün');
    expect(gunEtiketi(new Date(2026, 10, 30, 23, 59), simdi)).toBe('Dün');
    expect(gunEtiketi(new Date(2026, 10, 29, 12, 0), simdi)).toBe('29 Kasım');
    expect(gunEtiketi(new Date(2025, 11, 31, 12, 0), simdi)).toBe('31 Aralık 2025');
    expect(gunEtiketi(new Date(2025, 11, 31, 23, 0), new Date(2026, 0, 1, 1, 0))).toBe('Dün');
  });

  it('gün anahtarı aynı takvim gününde eşit, komşu günlerde farklıdır', () => {
    expect(gunAnahtari(new Date(2026, 11, 5, 0, 0))).toBe(gunAnahtari(new Date(2026, 11, 5, 23, 59)));
    expect(gunAnahtari(new Date(2026, 11, 5, 23, 59))).not.toBe(gunAnahtari(new Date(2026, 11, 6, 0, 0)));
    expect(gunAnahtari(new Date(2026, 0, 31))).not.toBe(gunAnahtari(new Date(2026, 1, 1)));
  });
});
