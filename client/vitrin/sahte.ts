// Kılavuz ekran görüntüleri için örnek veri ve sahte api. Kişiler ve yazışmalar uydurmadır.
// Tipler gerçek arayüzle aynıdır: Api değişirse tip denetimi burada da uyarır, görüntüler yeniden alınır.
import type { Cihazim, Duyuru, Grup, GrupAyrinti, KopruYonetimOzeti, KvkkBasvuruKaydi, ListeKisi, Vakif, Yetki, YonetimOzeti, YoneticiOzeti, YoneticilerOzeti, YoneticiVakif } from '@sydv/shared';
import { KOSUL_SURUM } from '@sydv/shared';
import { okunmamisToplami, type Api, type Asama, type Bekleme, type Ben, type GecmisKayit, type KilitNedeni, type KisiListesi, type Olay } from '../src/ortak';
import { ilkZaman, type Hatirlatici, type HatirlaticiGirdi } from '../src/hatirlatma';
import { kaldirmaBilgisi } from '../src/kaldirma';

const DERINCE: Vakif = { id: 1, ad: 'DERİNCE', ilce: 'DERİNCE', il: 'KOCAELİ' };
const KORFEZ: Vakif = { id: 2, ad: 'KÖRFEZ', ilce: 'KÖRFEZ', il: 'KOCAELİ' };
const GEBZE: Vakif = { id: 3, ad: 'GEBZE', ilce: 'GEBZE', il: 'KOCAELİ' };

const once = (dk: number) => new Date(Date.now() - dk * 60_000).toISOString();

const kisi = (id: number, ad: string, soyad: string, unvan: string, vakif: Vakif, ek: Partial<ListeKisi> = {}): ListeKisi => ({
  id,
  ad,
  soyad,
  unvan,
  vakif,
  foto: 0,
  favori: false,
  engelli: false,
  durum: 'cevrimici',
  durum_mesaji: '',
  son_gorulme: null,
  ...ek,
});

const AYSE = kisi(2, 'Ayşe', 'DEMİR', 'Vakıf Müdürü', DERINCE, { favori: true });
const MEHMET = kisi(3, 'Mehmet', 'KAYA', 'Büro Görevlisi', DERINCE, { durum: 'mesgul', durum_mesaji: 'Toplantıdayım' });
const ZEYNEP = kisi(4, 'Zeynep', 'ARSLAN', 'Sosyal Yardım ve İnceleme Görevlisi', KORFEZ, { favori: true, durum: 'disarida', durum_mesaji: 'Hane ziyaretinde' });
const HASAN = kisi(5, 'Hasan', 'ÇELİK', 'Sosyal Yardım ve İnceleme Görevlisi', GEBZE, { durum: 'cevrimdisi', son_gorulme: once(190) });
const ELIF = kisi(6, 'Elif', 'ŞAHİN', 'Büro Görevlisi', KORFEZ);
const MURAT = kisi(8, 'Murat', 'ÖZTÜRK', 'Büro Görevlisi', KORFEZ, { durum: 'cevrimdisi', son_gorulme: once(45) });
// Yalnızca müdür rolündeki il grubunda görünürler.
const FATMA = kisi(9, 'Fatma', 'AYDIN', 'Vakıf Müdürü', GEBZE);
const CEMAL = kisi(10, 'Cemal', 'KOÇ', 'Vakıf Müdürü', KORFEZ, { durum: 'disarida' });
const KISILER = [AYSE, MEHMET, ZEYNEP, HASAN, ELIF];

const VAKIF_GRUBU: Grup = { id: 1, ad: 'DERİNCE SYDV', vakif: true, coklu: false, yonetici: false, uye_sayisi: 3 };
/** Yalnızca müdür rolünde listelenir. */
const IL_GRUBU: Grup = { id: 4, ad: 'Kocaeli Vakıf Müdürleri', vakif: true, mudurler: true, coklu: false, yonetici: false, uye_sayisi: 3 };
const INCELEME: Grup = { id: 2, ad: 'Kocaeli inceleme görevlileri', vakif: false, coklu: false, yonetici: true, uye_sayisi: 3 };
/** Vakıf ekranında "Hepsine yaz" ile açılmış çoklu sohbet. */
const COKLU: Grup = { id: 3, ad: 'KÖRFEZ SYDV · Büro Görevlisi', vakif: false, coklu: true, yonetici: false, uye_sayisi: 3 };

const YETKILER: Record<string, Yetki> = {
  uye: { kurucu: false, duyuru: false, uyelik: false, iller: null },
  mudur: { kurucu: false, duyuru: false, uyelik: false, iller: null },
  kurucu: { kurucu: true, duyuru: true, uyelik: true, iller: null },
  // Hem vakıf müdürü hem genel yönetici (kaldırma penceresinde düşecek yetki).
  genel: { kurucu: false, duyuru: true, uyelik: true, iller: null },
};

/** Kişisel veri başvuruları: Ali'nin cevaplanmış bir başvurusu; kurucunun listesinde ayrıca cevap bekleyen iki başvuru. */
const KVKK: KvkkBasvuruKaydi[] = [
  {
    id: 3,
    ad: 'Zeynep',
    soyad: 'ARSLAN',
    vakif: 'KÖRFEZ',
    tur: 'bilgi',
    metin: 'Hakkımda hangi verilerin tutulduğunu ve giriş kayıtlarımın ne kadar saklandığını öğrenmek istiyorum.',
    zaman: once(60 * 24 * 26),
    cevap: null,
    cevap_zaman: null,
  },
  {
    id: 2,
    ad: 'Mehmet',
    soyad: 'KAYA',
    vakif: 'GEBZE',
    tur: 'duzeltme',
    metin: 'Ünvanım yanlış görünüyor; “Büro Görevlisi” olarak düzeltilmesini rica ederim.',
    zaman: once(60 * 24 * 3),
    cevap: null,
    cevap_zaman: null,
  },
  {
    id: 1,
    ad: 'Ali',
    soyad: 'YILMAZ',
    vakif: 'DERİNCE',
    tur: 'silme',
    metin: 'Profil fotoğrafımın sunucudan silinmesini istiyorum.',
    zaman: once(60 * 24 * 12),
    cevap: 'Fotoğrafınız sunucudan silindi. Yedeklerden en geç 14 gün içinde çıkar.',
    cevap_zaman: once(60 * 24 * 10),
  },
];

const benKim = (rol: string): Ben => ({
  id: 1,
  ad: 'Ali',
  soyad: 'YILMAZ',
  unvan: rol === 'mudur' || rol === 'genel' ? 'Vakıf Müdürü' : 'Sosyal Yardım ve İnceleme Görevlisi',
  vakif: DERINCE,
  foto: 0,
  durum: 'cevrimici',
  durum_mesaji: 'Masamdayım',
  mudur: rol === 'mudur' || rol === 'genel',
  yonetici: rol === 'kurucu' || rol === 'genel',
  yetki: YETKILER[rol] ?? YETKILER.uye!,
});

const LISTE: KisiListesi = {
  kisiler: KISILER,
  gruplar: [VAKIF_GRUBU, INCELEME, COKLU],
  eskiGruplar: [],
  sohbetler: [2, -2, -3, 4, 3],
  okunmamis: { 4: 2, [-2]: 1 },
  ozetler: {
    2: { metin: 'Teşekkürler, yarın imzaya sunarım.', zaman: once(4), giden: true },
    [-2]: { metin: 'Zeynep: Toplantı notlarını ekledim.', zaman: once(18), giden: false },
    [-3]: { metin: 'Elif: Ben hazırlıyorum, öğleden sonra gönderirim.', zaman: once(6), giden: false },
    4: { metin: 'Dosyayı gönderdim, bakabilir misiniz?', zaman: once(35), giden: false },
    3: { metin: 'Siz 🙏 bıraktınız: Tamamdır.', zaman: once(60 * 26), giden: false },
  },
  tumu: [],
  // Vakıf grubu sessizde: bildirim gelmez, okunmamış sayısı gri görünür.
  sessiz: [-1],
};

const GECMIS: Record<number, GecmisKayit[]> = {
  2: [
    { mesaj_id: 'a1', yon: 'gelen', zaman: once(42), durum: 'okundu', metin: 'Günaydın Ali Bey, mütevelli heyeti gündemi hazır mı?' },
    { mesaj_id: 'a2', yon: 'giden', zaman: once(40), durum: 'okundu', metin: 'Günaydın, hazır. Taslağı ekte gönderiyorum.' },
    { mesaj_id: 'a3', yon: 'giden', zaman: once(39), durum: 'okundu', dosya: { dosya_id: 'd1', ad: 'Gündem taslağı.docx', boyut: 48_200 } },
    {
      mesaj_id: 'a4',
      yon: 'gelen',
      zaman: once(12),
      durum: 'okundu',
      metin: 'Üçüncü maddeyi ikinciyle birleştirelim, gerisi uygun.',
      yanit: { mesaj_id: 'a3', ozet: 'Gündem taslağı.docx', kimden: 'ben' },
      ifadeler: { ben: '👍' },
    },
    { mesaj_id: 'a5', yon: 'giden', zaman: once(4), durum: 'teslim', metin: 'Teşekkürler, yarın imzaya sunarım.' },
  ],
  [-2]: [
    { mesaj_id: 'g1', yon: 'bilgi', zaman: once(60 * 30), durum: 'okundu', metin: 'Grubu siz kurdunuz' },
    { mesaj_id: 'g2', yon: 'giden', zaman: once(95), durum: 'okundu', metin: 'Perşembe günkü il toplantısı saat 14.00’te.', uyeler: { 4: 'okundu', 5: 'teslim' } },
    { mesaj_id: 'g3', yon: 'gelen', zaman: once(60), durum: 'okundu', metin: 'Katılacağım.', gonderen: 5 },
    { mesaj_id: 'g4', yon: 'gelen', zaman: once(18), durum: 'okundu', metin: 'Toplantı notlarını ekledim.', gonderen: 4, ifadeler: { ben: '🙏' } },
  ],
  [-3]: [
    {
      mesaj_id: 'c1',
      yon: 'giden',
      zaman: once(14),
      durum: 'okundu',
      metin: 'Merhaba, vakfınıza devredilecek bir dosya için yazıyorum. Devir yazısını hanginiz hazırlayabilir?',
      uyeler: { 6: 'okundu', 8: 'teslim' },
    },
    { mesaj_id: 'c2', yon: 'gelen', zaman: once(6), durum: 'okundu', metin: 'Ben hazırlıyorum, öğleden sonra gönderirim.', gonderen: 6 },
    { mesaj_id: 'c3', yon: 'giden', zaman: once(5), durum: 'teslim', metin: 'Teşekkürler Elif Hanım.', uyeler: { 6: 'teslim', 8: 'teslim' } },
  ],
  [-4]: [
    { mesaj_id: 'i1', yon: 'gelen', zaman: once(70), durum: 'okundu', metin: 'Arkadaşlar, il toplantısının gündemine eklemek istediğiniz konu var mı?', gonderen: 9 },
    { mesaj_id: 'i2', yon: 'giden', zaman: once(55), durum: 'okundu', metin: 'Hane ziyareti takvimini konuşabiliriz.', uyeler: { 9: 'okundu', 10: 'teslim' } },
    { mesaj_id: 'i3', yon: 'gelen', zaman: once(20), durum: 'okundu', metin: 'Bizim için de uygun.', gonderen: 10 },
  ],
  // Arama, silme ve iletme görüntüleri: iletilmiş dosya, silinmiş mesaj, "rapor" dört mesajda geçer.
  4: [
    { mesaj_id: 'z1', yon: 'gelen', zaman: once(52), durum: 'okundu', metin: 'Merhaba Ali Bey, Derince’ye taşınan ailenin hane ziyaret raporu bizde.' },
    { mesaj_id: 'z2', yon: 'gelen', zaman: once(51), durum: 'okundu', iletildi: true, dosya: { dosya_id: 'd2', ad: 'Hane ziyaret raporu.pdf', boyut: 312_000 } },
    { mesaj_id: 'z3', yon: 'giden', zaman: once(46), durum: 'okundu', metin: 'Teşekkürler. Rapordaki adres güncel mi?' },
    { mesaj_id: 'z4', yon: 'gelen', zaman: once(40), durum: 'okundu', silindi: true },
    { mesaj_id: 'z5', yon: 'gelen', zaman: once(36), durum: 'okundu', metin: 'Adres güncel; telefon numarası raporun ikinci sayfasında.' },
    { mesaj_id: 'z6', yon: 'gelen', zaman: once(35), durum: 'okundu', metin: 'Dosyayı gönderdim, bakabilir misiniz?' },
  ],
};

const GRUPLAR: Record<number, GrupAyrinti> = {
  1: { ...VAKIF_GRUBU, uyeler: [AYSE, MEHMET].map((k) => ({ ...k, yonetici: false })) },
  2: { ...INCELEME, uyeler: [ZEYNEP, HASAN].map((k) => ({ ...k, yonetici: false })) },
  3: { ...COKLU, uyeler: [ELIF, MURAT].map((k) => ({ ...k, yonetici: false })) },
  4: { ...IL_GRUBU, uyeler: [CEMAL, FATMA].map((k) => ({ ...k, yonetici: false })) },
};

const dkSonra = (dk: number) => Date.now() + dk * 60_000;
/** Bugünden `gun` gün sonra, verilen saatte (yerel). */
const gunSaat = (gun: number, saat: number) => {
  const t = new Date();
  return new Date(t.getFullYear(), t.getMonth(), t.getDate() + gun, saat).getTime();
};
const hatirlatici = (id: string, g: HatirlaticiGirdi, ek: Partial<Hatirlatici> = {}): Hatirlatici => ({
  ...g,
  id,
  zaman: ilkZaman(g, Date.now()) ?? g.baslangic,
  olusturma: Date.now(),
  ...ek,
});
const HATIRLATICILAR: Hatirlatici[] = [
  hatirlatici('h1', { baslik: 'Ödeme listesini müdüre gönder', onem: 'acil', baslangic: dkSonra(-12) }),
  hatirlatici('h2', { baslik: 'Toplantı salonunu ayırt', onem: 'normal', baslangic: dkSonra(-3) }),
  hatirlatici('h3', { baslik: 'Hane ziyareti raporunu tamamla', onem: 'onemli', baslangic: dkSonra(95) }),
  hatirlatici('h4', { baslik: 'Aylık yardım listesini hazırla', not: 'Önceki ayın listesi ortak klasörde.', onem: 'onemli', baslangic: gunSaat(-40, 9), tekrar: { t: 'ayGunu', her: 1, sira: 1, gun: 'isgunu' } }),
  hatirlatici('h5', { baslik: 'Haftalık değerlendirme toplantısı', onem: 'normal', baslangic: gunSaat(-14, 10), tekrar: { t: 'hafta', her: 1, gunler: [1] } }),
  hatirlatici('h6', { baslik: 'Evrakları arşive teslim et', onem: 'normal', baslangic: gunSaat(-1, 15) }, { tamamlandi: gunSaat(-1, 15) + 20 * 60_000 }),
];

/** Duyurunun bitişi: bugünden `gun` gün sonraki günün bitimi (sunucunun yazdığı gibi). */
const gunSonuSonra = (gun: number) => {
  const t = new Date();
  return new Date(t.getFullYear(), t.getMonth(), t.getDate() + gun + 1).toISOString();
};
/** Yarın sabah dokuz: zamanlanmış örnek duyuru. */
const yarinDokuz = () => {
  const t = new Date();
  return new Date(t.getFullYear(), t.getMonth(), t.getDate() + 1, 9).toISOString();
};

/** Örnek duyuru: verilmeyen alanlar okunmuş, sabitlenmemiş, eksiz, herkese giden bir duyurudur. */
const duyuru = (id: number, d: Partial<Duyuru> & Pick<Duyuru, 'metin' | 'zaman' | 'yazan'>): Duyuru => ({
  id,
  hedef: 'herkes',
  hedef_vakif: null,
  hedef_unvanlar: null,
  hedef_iller: null,
  duzenlendi: null,
  benim: false,
  okundu: true,
  dosyalar: [],
  sabit: false,
  bitis: gunSonuSonra(30),
  onay: false,
  onemli: false,
  yonetir: false,
  anket: null,
  okuyan: null,
  hedef_sayisi: null,
  yayin: null,
  hatirlatildi: null,
  ...d,
});
const YONETIM_ADI = { id: 9, ad: 'Köprü', soyad: 'YÖNETİMİ', unvan: 'Genel yönetici', vakif: 'DERİNCE' };

/** Gelen duyurular; yazabilen (müdür, yönetici) ayrıca "Gönderdiklerim"de kendi yazdıklarını görür. */
const duyurular = (ben: Ben): Duyuru[] => {
  const gelen = [
    duyuru(2, {
      metin: '**Köprü’ye hoş geldiniz**\nYeni sürümde:\n- Profil fotoğrafını kadrajlama\n- Bilgisayarlarım ekranı\n- Duyuru önizlemesi',
      zaman: once(50),
      yazan: YONETIM_ADI,
      okundu: false,
      sabit: true,
      onay: true,
    }),
    duyuru(3, {
      metin: '**Cumartesi 22.00’de kısa bakım**\nKöprü yarım saat kadar bağlanamayabilir; yazdığınız mesajlar bağlantı gelince gider.',
      zaman: once(60 * 26),
      yazan: YONETIM_ADI,
      okundu: false,
      onemli: true,
      bitis: gunSonuSonra(1),
    }),
    duyuru(1, {
      hedef: 'vakif',
      hedef_vakif: 'DERİNCE',
      metin: '**Yılsonu yemeği için hangi gün uygun?**\nOylarınızı cuma akşamına kadar bekliyorum. Menü ekte.',
      zaman: once(60 * 5),
      yazan: { id: 2, ad: 'Ayşe', soyad: 'DEMİR', unvan: 'Vakıf Müdürü', vakif: 'DERİNCE' },
      dosyalar: [{ id: 'f1', ad: 'Yemek listesi.pdf', boyut: 182_000 }],
      bitis: gunSonuSonra(7),
      anket: {
        coklu: false,
        secenekler: [
          { id: 1, metin: 'Cuma akşamı', oy: 2 },
          { id: 2, metin: 'Cumartesi öğlen', oy: 1 },
        ],
        oyum: [1],
        katilan: 3,
      },
    }),
    // İzmit il merkezi: müdürü Kocaeli'nin il sorumlusudur.
    duyuru(4, {
      hedef_iller: ['Kocaeli'],
      metin: '**9 Ocak il toplantısı**\nSaat 10.00’da İzmit’te. Gündem ekte.',
      zaman: once(60 * 24 * 8),
      yazan: { id: 10, ad: 'Serkan', soyad: 'KOÇ', unvan: 'Vakıf Müdürü', vakif: 'İZMİT' },
      dosyalar: [{ id: 'f2', ad: 'Gündem.pdf', boyut: 96_000 }],
      bitis: gunSonuSonra(23),
    }),
  ];
  if (!ben.yetki.duyuru && !ben.mudur) return gelen;
  // Müdür kendi vakfına, yönetici herkese yazar.
  const kitle = ben.yetki.duyuru ? 2_480 : 14;
  const benim = {
    ...(ben.yetki.duyuru ? {} : { hedef: 'vakif' as const, hedef_vakif: 'DERİNCE' }),
    yazan: { id: ben.id, ad: ben.ad, soyad: ben.soyad, unvan: ben.unvan, vakif: 'DERİNCE' },
    benim: true,
    yonetir: true,
    hedef_sayisi: kitle,
  };
  return [
    duyuru(11, { ...benim, metin: '**Yeni yıl mesaisi**\n2 Ocak’ta mesai 10.00’da başlar.', zaman: yarinDokuz(), yayin: yarinDokuz(), bitis: gunSonuSonra(8) }),
    duyuru(12, {
      ...benim,
      metin: '**Kişisel veri saklama talimatı**\nYeni talimatı okuyup “Okudum”a basın.',
      zaman: once(60 * 30),
      onay: true,
      okuyan: Math.round(kitle * 0.64),
      hatirlatildi: once(60 * 20),
      bitis: gunSonuSonra(1),
    }),
    duyuru(13, { ...benim, metin: '**Arşiv düzenlemesi**\nPerşembe öğleden sonra arşiv odası kapalı.', zaman: once(60 * 24 * 2), okuyan: Math.round(kitle * 0.77), bitis: gunSonuSonra(12) }),
    ...gelen,
  ];
};

/** "Kim okudu" ekranı: müdürün 14 kişilik vakfında onay isteyen duyuru (9 kişi onayladı, 5 kişi onaylamadı). */
const okuyan = (ad: string, soyad: string, unvan: string, dk: number) => ({ ad, soyad, unvan, vakif: 'DERİNCE', zaman: once(dk) });
const okumayan = (ad: string, soyad: string, unvan: string) => ({ ad, soyad, unvan, vakif: 'DERİNCE' });
const OKUMA = {
  okuyanlar: [
    okuyan('Mehmet', 'KAYA', 'Büro Görevlisi', 40),
    okuyan('Selin', 'AYDIN', 'Sosyal Yardım ve İnceleme Görevlisi', 90),
    okuyan('Kemal', 'ARI', 'Yardımcı Hizmet Görevlisi', 200),
    okuyan('Gül', 'YAVUZ', 'Muhasebe Görevlisi', 260),
    okuyan('Oğuz', 'TEKİN', 'Sosyal Yardım ve İnceleme Görevlisi', 320),
    okuyan('Derya', 'KILIÇ', 'Büro Görevlisi', 400),
    okuyan('Yusuf', 'ŞEN', 'Şoför', 600),
    okuyan('Esra', 'POLAT', 'Sosyal Yardım ve İnceleme Görevlisi', 900),
    okuyan('Tuncay', 'EROL', 'Büro Görevlisi', 1300),
  ],
  okumayanlar: [
    okumayan('Fatma', 'ÖZTÜRK', 'Büro Görevlisi'),
    okumayan('Burak', 'ER', 'Geçici Personel'),
    okumayan('Hülya', 'DOĞAN', 'Sosyal Yardım ve İnceleme Görevlisi'),
    okumayan('Cem', 'AKSOY', 'Yardımcı Hizmet Görevlisi'),
    okumayan('Nihan', 'ÇAKIR', 'Muhasebe Görevlisi'),
  ],
  okumayan_sayisi: 5,
};

const YONETIM: YonetimOzeti = {
  vakif: DERINCE,
  basvurular: [
    { id: 1, ad: 'Fatma', soyad: 'ÖZTÜRK', unvan: 'Büro Görevlisi', olusturma: once(25), cihaz_adi: 'DERINCE-PC-04', mevcut: null },
  ],
  davetler: [{ id: 1, ipucu: 'K7MP', olusturma: once(60 * 20), son: new Date(Date.now() + 6 * 86_400_000).toISOString(), mudur: false }],
  uyeler: [
    { id: 1, ad: 'Ali', soyad: 'YILMAZ', unvan: 'Vakıf Müdürü', mudur: true },
    { id: 3, ad: 'Mehmet', soyad: 'KAYA', unvan: 'Büro Görevlisi', mudur: false },
    // Müdür katılmadan önce Köprü yönetiminin atadığı vakıf sorumlusu: kılavuzda müdürün "Sorumluluğu kaldır"ı görünür.
    { id: 7, ad: 'Selin', soyad: 'AYDIN', unvan: 'Sosyal Yardım ve İnceleme Görevlisi', mudur: false, sorumlu: true },
  ],
  mudur_atar: true,
};

const YONETICI: YoneticiOzeti = {
  bekleyen: 1,
  vakiflar: [
    { ...GEBZE, mudur: 0, uye: 4, basvuru: 1, bekleyen: 1 },
    { ...DERINCE, mudur: 1, uye: 3, basvuru: 0, bekleyen: 0 },
    { ...KORFEZ, mudur: 1, uye: 6, basvuru: 0, bekleyen: 0 },
  ],
};
/** Kocaeli'nin henüz katılmayan vakıfları (ilin sayfasında soluk). */
const KOCAELI_KATILMAYAN: YoneticiVakif[] = ['KOCAELİ', 'BAŞİSKELE', 'ÇAYIROVA', 'DARICA', 'DİLOVASI', 'GÖLCÜK', 'İZMİT', 'KANDIRA', 'KARAMÜRSEL', 'KARTEPE'].map(
  (ad, i) => ({ id: 101 + i, ad, ilce: ad, il: 'KOCAELİ', mudur: 0, uye: 0, basvuru: 0, bekleyen: 0 }),
);
/** Köprü yönetiminin açılışı: bekleyen başvuru, katılımı olan Kocaeli, katlanmış öteki iller. */
const KOPRU: KopruYonetimOzeti = {
  bekleyen: 1,
  basvurular: [{ id: 1, ad: 'Emre', soyad: 'ÇELİK', unvan: 'Büro Görevlisi', olusturma: new Date().toISOString(), vakif: GEBZE, tur: 'mudursuz' }],
  iller: [
    { il: 'KOCAELİ', vakif: 13, katilan: 3, uye: 13, mudursuz: 1, bekleyen: 1 },
    ...(['ADANA', 'ANKARA', 'BOLU', 'DÜZCE', 'İSTANBUL', 'SAKARYA'] as const).map((il) => ({ il, vakif: 12, katilan: 0, uye: 0, mudursuz: 0, bekleyen: 0 })),
  ],
};

const IL = (il: string): Yetki => ({ kurucu: false, duyuru: true, uyelik: true, iller: [il] });
const DUYURU: Yetki = { kurucu: false, duyuru: true, uyelik: false, iller: null };
const YONETICILER: YoneticilerOzeti = {
  yoneticiler: [
    { id: 1, ad: 'Ali', soyad: 'YILMAZ', unvan: 'Sosyal Yardım ve İnceleme Görevlisi', vakif: 'DERİNCE', yetki: YETKILER.kurucu!, atanan: YETKILER.kurucu!, merkez: null },
    // İl merkezinin müdürü: il sorumluluğu müdürlükle gelir, kendisine verilmiş yetkisi yok.
    { id: 8, ad: 'Hasan', soyad: 'ÇELİK', unvan: 'Vakıf Müdürü', vakif: 'KOCAELİ', yetki: IL('KOCAELİ'), atanan: YETKILER.uye!, merkez: 'KOCAELİ' },
    { id: 4, ad: 'Zeynep', soyad: 'ARSLAN', unvan: 'Sosyal Yardım ve İnceleme Görevlisi', vakif: 'KÖRFEZ', yetki: IL('SAKARYA'), atanan: IL('SAKARYA'), merkez: null },
    { id: 6, ad: 'Elif', soyad: 'ŞAHİN', unvan: 'Büro Görevlisi', vakif: 'KÖRFEZ', yetki: DUYURU, atanan: DUYURU, merkez: null },
  ],
  kayit: [
    { id: 2, zaman: once(60 * 3), yapan: 'Zeynep ARSLAN', islem: 'mudur_yapildi', kisi: 'Ayşe DEMİR', vakif: 'DERİNCE', ayrinti: '' },
    { id: 1, zaman: once(60 * 28), yapan: 'Ali YILMAZ', islem: 'yetki_verildi', kisi: 'Zeynep ARSLAN', vakif: null, ayrinti: 'İl sorumlusu: SAKARYA' },
  ],
  iller: ['KOCAELİ', 'SAKARYA', 'İSTANBUL'],
};

const CIHAZLAR: Cihazim[] = [
  { id: 1, ad: 'DERINCE-PC-02', olusturma: once(60 * 24 * 40), son_gorulme: once(1), bu: true, bagli: true, etkin: true },
  { id: 2, ad: 'DIZUSTU-02', olusturma: once(60 * 24 * 9), son_gorulme: once(60 * 14), bu: false, bagli: false, etkin: false },
];

export function sahteApi(q: URLSearchParams): Api {
  const sahne = q.get('sahne') ?? 'ana';
  const rol = q.get('rol') ?? 'uye';
  // ?kabul=bekliyor: metinleri henüz kabul etmemiş üye (kabul penceresi görünür); ?kabul=guncellendi: önceki sürümü
  // kabul etmiş üye (pencere metinlerin güncellendiğini söyler).
  const kabul = q.get('kabul');
  // ?kvkk=cevap: kişisel veri başvurusu cevaplandı (ana ekranda şerit); kurucu rolünde iki başvuru cevap bekler.
  const ben: Ben = {
    ...benKim(rol),
    kosul: kabul === 'bekliyor' ? 0 : kabul === 'guncellendi' ? KOSUL_SURUM - 1 : KOSUL_SURUM,
    kvkk_yanit: q.get('kvkk') === 'cevap' ? 1 : 0,
    ...(rol === 'kurucu' ? { kvkk_bekleyen: KVKK.filter((b) => b.cevap === null).length } : {}),
  };
  const cihazlar = q.get('diger') === 'yok' ? CIHAZLAR.filter((c) => c.bu) : CIHAZLAR;
  const asama: Asama = sahne === 'giris' ? 'giris' : sahne === 'bekleme' ? 'onay_bekliyor' : sahne === 'pin' ? 'kilitli' : sahne === 'pin_olustur' ? 'pin_olustur' : 'hazir';
  const dinleyenler = new Set<(o: Olay) => void>();
  // ?bekleme=mudur: kodsuz başvurunun müdür onayını beklediği ekran; yoksa ikinci bilgisayarın onay kodu.
  const bekleme: Bekleme = q.get('bekleme') === 'mudur' ? { tur: 'mudur', kod: null } : { tur: 'cihaz', kod: '482913' };

  const tanimli: Partial<Api> = {
    asama: async () => asama,
    surum: async () => '0.1.51',
    // ?surum=var: "Yeni sürüm hazır" şeridi; ?surum=kurulamadi: sürüm bu bilgisayara kurulamadı.
    yeniSurum: async () => (q.get('surum') ? { surum: '0.1.90', kurulamadi: q.get('surum') === 'kurulamadi' } : null),
    guncellemeDurumu: async () => null,
    bildirimSesi: async () => true,
    bekleme: async () => bekleme,
    basvurum: async () => null,
    kvkkBasvurularim: async () => KVKK.filter((b) => b.ad === 'Ali'),
    kvkkBasvur: async (tur, metin) => ({ id: 9, tur, metin, zaman: new Date().toISOString(), cevap: null, cevap_zaman: null }),
    kvkkListe: async () => KVKK,
    kvkkCevapla: async () => {},
    vakifAra: async () => [DERINCE, KORFEZ, GEBZE].map((v) => ({ ...v, mudur_var: v.id !== 3 })),
    // ?saklanan=1: oturumu uzun süre açılmadığı için kapanmış hesabın geçmişi bu bilgisayarda duruyor.
    saklanan: async (sil) => !sil && q.has('saklanan'),
    ben: async () => ben,
    kisiler: async () => (ben.mudur ? { ...LISTE, gruplar: [VAKIF_GRUBU, IL_GRUBU, INCELEME, COKLU] } : LISTE),
    // Kilit ekranında "3 yeni mesaj bekliyor" yazar.
    okunmamisSayisi: async () => okunmamisToplami(LISTE),
    // Kilit ekranı: ?neden=bosta|ekran|elle (yoksa açılış), ?hak=1..5 (kalan yanlış PIN hakkı), ?etkin=DIZUSTU-02 (Köprü
    // öteki bilgisayarda kullanılıyor), ?diger=yok (son bilgisayar), ?diger=bilinmiyor (bağlantı yok: öteki bilgisayarlar
    // sorulamadı). Bu sorgular "Hesabımı bu bilgisayardan kaldır" penceresine de uyar (bkz. cihazlarim).
    kilitBilgisi: async () => ({
      ben: { ad: ben.ad, soyad: ben.soyad, vakif: ben.vakif.ad, foto: null },
      neden: (q.get('neden') as KilitNedeni | null) ?? 'acilis',
      bostaDk: 15,
      mesaj: okunmamisToplami(LISTE),
      duyuru: 1,
      hatirlatici: 2,
      kalanHak: Number(q.get('hak')) || 5,
      baska: q.get('etkin'),
      kaldirma: kaldirmaBilgisi(ben, q.get('diger') === 'bilinmiyor' ? null : cihazlar),
    }),
    kisi: async (id) => KISILER.find((k) => k.id === id) ?? null,
    // ?bilgisayar=yok: sohbetteki kişinin Köprü'ye girmiş bilgisayarı yok (açılışta "bilgisayarı yok" şeridi).
    bilgisayariVar: async () => q.get('bilgisayar') !== 'yok',
    ara: async () => ({ kisiler: [ZEYNEP, ELIF], vakiflar: [{ ...KORFEZ, personel_sayisi: 3 }] }),
    vakifPersonel: async () => [
      { unvan: 'Büro Görevlisi', kisiler: [ELIF, MURAT] },
      { unvan: 'Sosyal Yardım ve İnceleme Görevlisi', kisiler: [ZEYNEP] },
    ],
    engellenenler: async () => [],
    gecmis: async (id) => GECMIS[id] ?? [],
    yuklemeler: async () => [],
    grup: async (id) => GRUPLAR[id] ?? null,
    foto: async () => null,
    duyurular: async () => duyurular(ben),
    duyuruOkuma: async () => OKUMA,
    duyuruIller: async () => ['Kocaeli', 'Sakarya', 'Bolu', 'Düzce'],
    // Müdür yalnız kendi vakfına yazar; yönetici ille, vakıfla ya da bütün Türkiye'ye.
    duyuruKitle: async (_hedef, ek) => (ek?.iller?.length ? 48 * ek.iller.length : ek?.vakif_id || !ben.yetki.duyuru ? 14 : 2_480),
    hatirlaticilar: async () => HATIRLATICILAR,
    cihazIstekleri: async () => [],
    cihazlarim: async () => {
      if (q.get('diger') === 'bilinmiyor') throw new Error('Sunucuya bağlanılamadı');
      return cihazlar;
    },
    // ?uyari=cihaz: hesaba başka yerden bir bilgisayar eklenmiş (ana ekranda şerit, Bilgisayarlarım'da işaret).
    yeniCihazlar: async () => (q.get('uyari') === 'cihaz' ? [2] : []),
    cihazlariTanidim: async () => {},
    yonetim: async () => YONETIM,
    // İlin sayfası Kocaeli'nin bütün vakıflarını, arama üyesi olanları verir.
    yoneticiVakiflar: async (_q, il) => (il ? { ...YONETICI, vakiflar: [...YONETICI.vakiflar, ...KOCAELI_KATILMAYAN] } : YONETICI),
    // ?il=tek: tek ilin sorumlusu (il listesi görünmez, doğrudan Kocaeli açılır).
    yoneticiOzet: async () => (q.get('il') === 'tek' ? { ...KOPRU, iller: KOPRU.iller.slice(0, 1) } : KOPRU),
    yoneticiler: async () => YONETICILER,
    pinGir: async () => ({ ok: true }),
    pinDegistir: async () => ({ ok: true }),
    bagli: async () => true,
    giris: async () => ({ ok: true }),
    bilgisayarEkle: async () => ({ ok: true }),
    olay: (f) => (dinleyenler.add(f), () => void dinleyenler.delete(f)),
    yaziyor: () => {},
    taslakBildir: () => {},
    hataBildir: (m) => console.error('[arayüz hatası]', m),
  };
  // Tanımlanmayan çağrılar (gönder, kaydet, sil...) sessizce başarılı döner: görüntü alınırken bir şey değişmez.
  return new Proxy(tanimli, { get: (h, ad) => h[ad as keyof Api] ?? (async () => undefined) }) as Api;
}
