import { describe, expect, it } from 'vitest';
import {
  adresSitesi,
  baglantiParcalari,
  baslikAyir,
  baslikliMetin,
  bicimle,
  bulunanParcalar,
  duyuruSonGunu,
  duzMetin,
  gunAnahtari,
  gunAyYaz,
  konusuzSohbetAdi,
  gunEtiketi,
  gunFarki,
  gunKisaAyYaz,
  gunSonra,
  haftaGunuYaz,
  kalinYap,
  katla,
  listeYap,
  saatYaz,
  satirIci,
  tarihSaatGirdisi,
  tarihSaatten,
  tarihten,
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

  it('yön karakterleri adresin dışında kalır; ipucu için gidilecek site bulunur', () => {
    const RLO = '\u202e';
    expect(baglantiParcalari(`Belge: ${RLO}https://kotu.example/${RLO}rt.vog`)).toEqual([
      { m: `Belge: ${RLO}` },
      { m: 'https://kotu.example/', bag: true },
      { m: `${RLO}rt.vog` },
    ]);
    expect(adresSitesi('https://www.turkiye.gov.tr/giris?x=1')).toBe('www.turkiye.gov.tr');
    // "@" öncesi site değildir; Kiril "а" ile yazılmış ad "xn--" ile ayırt edilir.
    expect(adresSitesi('https://www.turkiye.gov.tr@kotu.example/giris')).toBe('kotu.example');
    expect(adresSitesi('https://b\u0430nka.com.tr')).toMatch(/^xn--/);
    expect(adresSitesi('https://[')).toBeNull();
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

  it('başlık metnin kalın ilk satırıdır; ayrılır ve geri birleşir', () => {
    expect(baslikliMetin(' Bayram  mesaisi ', 'Nöbet listesi ekte.\n')).toBe('**Bayram mesaisi**\nNöbet listesi ekte.');
    expect(baslikAyir('**Bayram mesaisi**\n\nNöbet listesi ekte.')).toEqual({ baslik: 'Bayram mesaisi', govde: 'Nöbet listesi ekte.' });
    expect(baslikAyir('**Yalnız başlık**')).toEqual({ baslik: 'Yalnız başlık', govde: '' });
    // Başlıksız metin olduğu gibi kalır; boş başlık yazılmaz, başlıktaki yıldız atılır.
    expect(baslikliMetin('', 'Metin')).toBe('Metin');
    expect(baslikliMetin('**Kalın** başlık', 'x')).toBe('**Kalın başlık**\nx');
    // Satırın yalnız bir kısmı kalınsa ya da ilk satır değilse başlık sayılmaz.
    for (const m of ['**Toplantı** yarın', '**a** ve **b**\nc', 'Giriş\n**Bölüm**', '** boşluklu **\nx'])
      expect(baslikAyir(m)).toEqual({ baslik: null, govde: m });
  });

  it('listedeki önizleme düz metindir', () => {
    expect(duzMetin('Gündem:\n- **Bir**\n2) İki\n\nSon')).toBe('Gündem: Bir İki Son');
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

  it('duyuru süresi: gün farkı ay ve yıl sınırını doğru geçer; son gün bitişin bir an öncesidir', () => {
    expect(gunFarki(new Date(2026, 11, 31, 23, 0), new Date(2027, 0, 1, 0, 30))).toBe(1);
    expect(gunFarki(new Date(2026, 11, 17, 15, 0), new Date(2027, 0, 16))).toBe(30);
    expect(gunFarki(new Date(2026, 11, 17), new Date(2026, 11, 17, 23, 59))).toBe(0);
    expect(gunAnahtari(gunSonra(new Date(2026, 11, 17, 15, 0), 30))).toBe(gunAnahtari(new Date(2027, 0, 16)));
    // Sunucu bitişi son günün ertesi gece yarısına yazar.
    const son = duyuruSonGunu(new Date(2026, 11, 19).toISOString());
    expect(gunAnahtari(son)).toBe(gunAnahtari(new Date(2026, 11, 18)));
  });

  it('tarih ve saat girdileri: yazılan değer geri okunur, geçersiz değer null verir', () => {
    const t = new Date(2026, 11, 5, 9, 7);
    expect(tarihSaatGirdisi(t)).toBe('2026-12-05T09:07');
    expect(tarihSaatten(tarihSaatGirdisi(t))).toBe(t.getTime());
    expect(tarihten('2026-12-05')).toBe(new Date(2026, 11, 5).getTime());
    expect(tarihSaatten('')).toBeNull();
    expect(tarihten('5 Aralık')).toBeNull();
  });

  it('konusuz çoklu sohbetin adı açıldığı tarih ve saattir', () => {
    expect(konusuzSohbetAdi(new Date(2026, 11, 28, 16, 30))).toBe('Sohbet · 28 Aralık 16:30');
    expect(konusuzSohbetAdi(new Date(2027, 0, 5, 9, 5))).toBe('Sohbet · 5 Ocak 09:05');
  });

  it('gün anahtarı aynı takvim gününde eşit, komşu günlerde farklıdır', () => {
    expect(gunAnahtari(new Date(2026, 11, 5, 0, 0))).toBe(gunAnahtari(new Date(2026, 11, 5, 23, 59)));
    expect(gunAnahtari(new Date(2026, 11, 5, 23, 59))).not.toBe(gunAnahtari(new Date(2026, 11, 6, 0, 0)));
    expect(gunAnahtari(new Date(2026, 0, 31))).not.toBe(gunAnahtari(new Date(2026, 1, 1)));
  });
});
