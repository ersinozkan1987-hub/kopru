import { z } from 'zod';

/* ---------- Kimlik / kayıt ---------- */

export const VakifSema = z.object({
  id: z.number().int().positive(),
  ad: z.string().min(1).max(200),
  ilce: z.string().max(100).default(''),
  il: z.string().max(100).default(''),
});
export type Vakif = z.infer<typeof VakifSema>;

/** TC kimlik numarası sağlaması: 11 hane, ilki 0 değil, 10. ve 11. haneler kurala uyar. */
export function tcGecerli(tc: string): boolean {
  if (!/^[1-9]\d{10}$/.test(tc)) return false;
  const h = [...tc].map(Number);
  const tek = h[0]! + h[2]! + h[4]! + h[6]! + h[8]!;
  const cift = h[1]! + h[3]! + h[5]! + h[7]!;
  if ((((tek * 7 - cift) % 10) + 10) % 10 !== h[9]) return false;
  return h.slice(0, 10).reduce((a, b) => a + b, 0) % 10 === h[10];
}

/** Vakıf personeli ünvanları; kayıtta bu listeden seçilir. İlki yalnızca müdür davetiyle verilir. */
export const UNVANLAR = [
  'Vakıf Müdürü',
  'Sosyal Yardım ve İnceleme Görevlisi',
  'Büro Görevlisi',
  'Yardımcı Hizmet Görevlisi',
  'Geçici Personel',
  'FRIT Personeli',
] as const;
export type Unvan = (typeof UNVANLAR)[number];
export const MUDUR_UNVANI: Unvan = UNVANLAR[0];
/** Kişinin kendisinin ya da müdürün seçebildiği ünvanlar (müdürlük hariç). */
export const UYE_UNVANLARI = UNVANLAR.filter((u) => u !== MUDUR_UNVANI) as Exclude<Unvan, 'Vakıf Müdürü'>[];

/** Davet kodu: karışan harfler (I, L, O, 0, 1) yok; XXXX-XXXX biçiminde gösterilir. */
export const KOD_ALFABESI = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const KOD_UZUNLUGU = 8;
/** Yazılan kodu karşılaştırılabilir hale getirir: boşluk ve tire atılır, harfler büyütülür. */
export const kodNormal = (s: string) => s.replace(/[^A-Za-z0-9]/g, '').toUpperCase();
export const kodGoster = (kod: string) => `${kod.slice(0, 4)}-${kod.slice(4)}`;
const KodSema = z
  .string()
  .max(40)
  .transform(kodNormal)
  .pipe(z.string().regex(new RegExp(`^[${KOD_ALFABESI}]{${KOD_UZUNLUGU}}$`), 'Geçersiz davet kodu'));

/**
 * Yazının yönünü ya da görünümünü değiştiren görünmez karakterler: denetim karakterleri, yön işaretleri (RLO gibi),
 * sıfır genişlikli karakterler. Başkasının bildirdiği kişi, grup, bilgisayar ve dosya adlarından atılır: sağdan sola
 * çeviren işaretle yazılmış "rapor[RLO]fdp.exe" adı ekranda "raporexe.pdf" diye görünmesin. Mesaj metnine uygulanmaz.
 */
export const gorunmezleriAt = (s: string) => s.replace(/[\p{Cc}\p{Cf}\u2028\u2029]/gu, '');

/**
 * Bilgisayar adı, giriş isteyen tarafın bildirdiği bir etikettir; doğrulanamaz ve hesap sahibine onay ekranında gösterilir.
 * Yalnızca harf, rakam, nokta, tire ve alt çizgi kalır (boşluk yok: ad yerine inandırıcı bir cümle yazılamasın), en çok 40 karakter.
 */
export const cihazAdiTemizle = (s: string) => [...s.replace(/[^\p{L}\p{N}._-]/gu, '')].slice(0, 40).join('') || 'Bilgisayar';

const adSema = z.string().max(400).transform(gorunmezleriAt).pipe(z.string().trim().min(1).max(100));

/**
 * Kişi adının saklanan biçimi. Kişi nasıl yazarsa yazsın adın her sözcüğü büyük harfle başlar, soyadın tamamı büyük
 * harftir: "rabia ZEYNEP" + "özkan" → "Rabia Zeynep" + "ÖZKAN". Aradaki fazla boşluk tek boşluğa iner. Ad sunucuya
 * girerken biçimlenir; ekranlar ve bildirimler saklananı olduğu gibi gösterir.
 *
 * Türkçe i ve ı elle çevrilir (i → İ, I → ı): bu işlevler saklı adları da yeniden yazar (sunucudaki göç), sonuç
 * çalıştığı ortamın dil verisine bağlı kalmamalı.
 */
const tekBosluk = (s: string) => s.trim().replace(/\s+/g, ' ');
const trKucuk = (s: string) => s.replace(/I/g, 'ı').replace(/İ/g, 'i').toLowerCase();
const trBuyuk = (s: string) => s.replace(/i/g, 'İ').replace(/ı/g, 'I').toUpperCase();
export const adBicim = (s: string) => trKucuk(tekBosluk(s)).replace(/(^|[\s.-])\p{L}/gu, trBuyuk);
export const soyadBicim = (s: string) => trBuyuk(tekBosluk(s));
const kisiAdSema = adSema.transform(adBicim);
const soyadSema = adSema.transform(soyadBicim);

/** Müdürün onaylarken ya da sonradan düzeltebildiği bilgiler. */
export const KisiBilgiSema = z.object({ ad: kisiAdSema, soyad: soyadSema, unvan: z.enum(UYE_UNVANLARI) });
export type KisiBilgi = z.infer<typeof KisiBilgiSema>;
/** Başvuru onayındaki bilgi: müdürlük başvurusunu yalnızca Köprü yöneticisi müdür ünvanıyla onaylar. */
export const BasvuruBilgiSema = z.object({ ad: kisiAdSema, soyad: soyadSema, unvan: z.enum(UNVANLAR) });
export type BasvuruBilgi = z.infer<typeof BasvuruBilgiSema>;

/** Yönetici: üyeyi müdür yapar ya da müdürlüğünü alır (alırken yeni ünvanı verilir). */
export const MudurAyarSema = z
  .object({ mudur: z.boolean(), unvan: z.enum(UYE_UNVANLARI).optional() })
  .refine((g) => g.mudur || g.unvan !== undefined, 'Ünvan seçin');
/**
 * Vakıf sorumlusu atar (`true`) ya da sorumluluğu kaldırır. Atamayı Köprü yöneticisi müdürü Köprü'de olmayan vakıfta yapar;
 * kaldırmayı yönetici ya da vakfın müdürü yapar.
 */
export const SorumluAyarSema = z.object({ sorumlu: z.boolean() });
/** Vakıf sorumlusunun görünen adı (kişi kendi ünvanıyla görünür; bu ad yalnızca yetkisini anlatan etikettir). */
export const SORUMLU_ADI = 'Vakıf sorumlusu';
/** Yönetici: listede olmayan vakfı ekler. */
export const VakifOlusturSema = z.object({ ad: adSema, ilce: adSema, il: adSema });

const b64 = (bayt: number) =>
  z.string().refine((s) => {
    try {
      return atob(s).length === bayt;
    } catch {
      return false;
    }
  }, `${bayt} baytlık base64 bekleniyor`);

/** Signal ön anahtarları: Curve25519 açık anahtar 33 bayt, imza 64 bayt, Kyber1024 açık anahtar 1569 bayt. */
const imzaliAnahtar = (bayt: number) =>
  z.object({ id: z.number().int().min(1).max(0xffffff), pub: b64(bayt), imza: b64(64) });
const OnanahtarSema = z.object({ id: z.number().int().min(1).max(0xffffff), pub: b64(33) });

/** Bir cihazın açık Signal anahtarları; gizli kısımlar yalnızca cihazda kalır. */
export const AnahtarPaketiSema = z.object({
  kimlik_pub: b64(33),
  kayit_no: z.number().int().min(1).max(16380),
  imzali: imzaliAnahtar(33),
  kyber: imzaliAnahtar(1569),
  onanahtarlar: z.array(OnanahtarSema).max(200),
});
export type AnahtarPaketi = z.infer<typeof AnahtarPaketiSema>;

export const OnanahtarYukleSema = z.object({ onanahtarlar: z.array(OnanahtarSema).min(1).max(200) });

/* ---------- Kişisel veri başvurusu (KVKK m.11 ve m.13) ---------- */

/**
 * Üye, Kanun'un 11. maddesindeki haklarıyla ilgili talebini program içinden veri sorumlusuna iletir (Başvuru Tebliği
 * m.5: "başvuru amacına yönelik geliştirilmiş bir yazılım ya da uygulama"). Başvuruyu ve cevabı yalnızca başvuran ve
 * veri sorumlusu (kurucu) görür.
 */
export const KVKK_TURLERI = ['bilgi', 'duzeltme', 'silme', 'itiraz', 'diger'] as const;
export type KvkkTur = (typeof KVKK_TURLERI)[number];
export const KVKK_TUR_ADI: Record<KvkkTur, string> = {
  bilgi: 'Verilerim hakkında bilgi',
  duzeltme: 'Düzeltme',
  silme: 'Silme ya da yok etme',
  itiraz: 'İtiraz',
  diger: 'Diğer',
};
export const KVKK_METIN_ALT = 10;
export const KVKK_METIN_UST = 2000;
export const KVKK_CEVAP_UST = 4000;
/** Başvuru en geç bu kadar günde cevaplanır (Başvuru Tebliği m.6/5). */
export const KVKK_CEVAP_GUN = 30;
/** Başvuru ve cevabı, cevaptan (cevap yoksa başvurudan) sonra bu kadar gün saklanır; hesap silinse de. */
export const KVKK_SAKLAMA_GUN = 730;
/** Bir üyenin aynı anda cevap bekleyen başvurusu en çok bu kadardır. */
export const KVKK_ACIK_UST = 3;

export const KvkkBasvuruSema = z.object({ tur: z.enum(KVKK_TURLERI), metin: z.string().trim().min(KVKK_METIN_ALT).max(KVKK_METIN_UST) });
export const KvkkCevapSema = z.object({ cevap: z.string().trim().min(1).max(KVKK_CEVAP_UST) });

export interface KvkkBasvuru {
  id: number;
  tur: KvkkTur;
  metin: string;
  zaman: string;
  cevap: string | null;
  cevap_zaman: string | null;
}

/** Veri sorumlusunun gördüğü başvuru: başvuranın başvuru günündeki adı ve vakfı (hesap silinse de kayıtta kalır). */
export interface KvkkBasvuruKaydi extends KvkkBasvuru {
  ad: string;
  soyad: string;
  vakif: string;
}

/**
 * Üyelik isteği. T.C. doğrulanmaz; hesabın değişmeyen anahtarıdır (vakıf ya da cihaz değişse de aynı hesap).
 * Davet kodu varsa `kod`, yoksa başvurulan vakıf `vakif_id` ile verilir.
 */
/**
 * Aydınlatma Metni ve Kullanım Koşulları'nın yürürlükteki sürümü. Metin esaslı biçimde değişince artırılır:
 * kayıt bu sürümün kabulünü ister, eski sürümü kabul etmiş üyeye metinler yeniden gösterilir.
 */
export const KOSUL_SURUM = 2;
export const KOSUL_ADRESI = 'https://mesaj.ersinozkan.com/yardim/kosullar.html';
export const AYDINLATMA_ADRESI = 'https://mesaj.ersinozkan.com/yardim/aydinlatma.html';

export const KatilIstekSema = z
  .object({
    tc: z.string().refine(tcGecerli, 'Geçersiz TC kimlik numarası'),
    ad: kisiAdSema,
    soyad: soyadSema,
    unvan: z.enum(UNVANLAR),
    kod: KodSema.optional(),
    vakif_id: z.number().int().positive().optional(),
    cihaz_adi: z.string().min(1).max(100).transform(cihazAdiTemizle),
    paket: AnahtarPaketiSema,
    /** Kabul edilen metin sürümü (KOSUL_SURUM). Bu adımı bilmeyen eski sürümler göndermez ve geri çevrilir. */
    kosul: z.number().int().optional(),
  })
  .refine((g) => (g.kod === undefined) !== (g.vakif_id === undefined), 'Davet kodu ya da vakıf verilmeli');

/**
 * Hesabı olan kişinin yeni bilgisayarı: yalnızca T.C. sorulur, giriş hesabın açık olduğu öteki bilgisayardan onaylanır.
 * Hesabın onay verebilecek bilgisayarı yoksa istek geri çevrilir; kişi üyelik formuyla (KatilIstekSema) devam eder.
 */
export const CihazEkleSema = z.object({
  tc: z.string().refine(tcGecerli, 'Geçersiz TC kimlik numarası'),
  cihaz_adi: z.string().min(1).max(100).transform(cihazAdiTemizle),
  paket: AnahtarPaketiSema,
});

export const KodIstekSema = z.object({ kod: KodSema });
/** Vakıf ya da ünvan değişikliği başvurusu: aynı vakıf verilirse yalnızca ünvan değişir. */
export const VakifDegistirSema = z.object({ vakif_id: z.number().int().positive(), unvan: z.enum(UNVANLAR) });

export interface KayitYanit {
  kullanici_id: number;
  cihaz_id: number;
  token: string;
  /**
   * Cihaz henüz kullanılamıyor: onaylanana kadar mesaj alamaz, anahtarları yayımlanmaz.
   * - cihaz: hesabın çalışan başka bir cihazı var; o cihazdan onaylanır. Kod iki ekranda gösterilir.
   * - mudur: başvuru vakıf müdürünün ya da vakıf sorumlusunun onayını bekliyor.
   */
  onay_bekliyor?: boolean;
  /**
   * mudur: vakfın müdürü ya da vakıf sorumlusu onaylar; yonetici: müdürlük başvurusu ya da ikisi de olmayan vakıf, Köprü
   * yönetimi onaylar.
   */
  bekleyen?: 'cihaz' | 'mudur' | 'yonetici';
  onay_kodu?: string;
}

/** Giriş ekranındaki vakıf araması (oturumsuz). */
export interface VakifSecenegi extends Vakif {
  /**
   * Başvuruyu vakıf içinden onaylayan var mı: müdür ya da vakıf sorumlusu; yoksa başvuru yöneticiye düşer. Ad eski
   * programlar için değişmedi.
   */
  mudur_var: boolean;
}

/** Müdürün gördüğü başvuru. */
export interface Basvuru {
  id: number;
  ad: string;
  soyad: string;
  unvan: string;
  olusturma: string;
  /** Başvurunun yapıldığı bilgisayar; program içinden vakıf değişikliği başvurusunda null. */
  cihaz_adi: string | null;
  /** T.C. daha önce onaylanmış bir hesaba aitse o hesap: onaylanırsa kişi bu hesapla devam eder. */
  mevcut: { ad: string; soyad: string; unvan: string; vakif: string } | null;
}

export interface Davet {
  id: number;
  /** Kodun ilk dört karakteri; tamamı yalnızca üretildiği anda gösterilir. */
  ipucu: string;
  olusturma: string;
  son: string;
  /** Yöneticinin ürettiği müdür daveti: kullanan kişi vakfın müdürü olur. */
  mudur: boolean;
}

export interface Uye {
  id: number;
  ad: string;
  soyad: string;
  unvan: string;
  mudur: boolean;
  /** Vakıf sorumlusu (müdürü Köprü'de olmayan vakıfta müdürün işlerini yapar); 0.1.95 ve öncesinin sunucusu göndermez. */
  sorumlu?: boolean;
}

export interface YonetimOzeti {
  vakif: Vakif;
  basvurular: Basvuru[];
  davetler: Davet[];
  uyeler: Uye[];
  /** Bakan kişi bu vakıfta müdür belirler ve müdür daveti üretir: Köprü yöneticisi; il merkezinde yalnızca genel yönetici ve kurucu. */
  mudur_atar: boolean;
}

/** Köprü yöneticisinin gördüğü vakıf satırı. */
export interface YoneticiVakif extends Vakif {
  mudur: number;
  /** Vakıf sorumlusu sayısı (müdür yokken başvurulara onlar bakar). */
  sorumlu?: number;
  uye: number;
  basvuru: number;
  /** Bu yöneticinin kararını bekleyen başvurular: müdürlük başvuruları, müdürü olmayan vakfın başvuruları, hesap devri ve yetkili hesap. */
  bekleyen: number;
}

export interface YoneticiOzeti {
  vakiflar: YoneticiVakif[];
  /** Yöneticinin karara bağlayacağı toplam başvuru sayısı. */
  bekleyen: number;
}

/** Köprü yönetiminde bir il: vakıflar, katılım ve bekleyen işler. */
export interface IlOzeti {
  il: string;
  /** İldeki bütün vakıflar. */
  vakif: number;
  /** Üyesi olan vakıflar. */
  katilan: number;
  uye: number;
  /** Üyesi olup müdürü de vakıf sorumlusu da olmayan vakıflar: başvurularına Köprü yönetimi karar verir. */
  mudursuz: number;
  /** Bu yöneticinin kararını bekleyen başvurular. */
  bekleyen: number;
}

/**
 * Yöneticinin kararını bekleyen başvuru; vakfın yönetim panelinde karara bağlanır. tur: neden yönetimde: müdürlük
 * başvurusu, başka vakıftaki hesabın devri, müdür ya da yönetici hesabı adına yeni bilgisayar, müdürü olmayan vakıf.
 */
export interface YoneticiBasvuru {
  id: number;
  ad: string;
  soyad: string;
  unvan: string;
  olusturma: string;
  vakif: Vakif;
  tur: 'mudurluk' | 'devir' | 'yetkili' | 'mudursuz';
}

/** Köprü yönetiminin açılış görünümü: kararınızı bekleyen başvurular ve yetki alanındaki iller. */
export interface KopruYonetimOzeti {
  basvurular: YoneticiBasvuru[];
  /** Bekleyen toplam (liste bundan kısa olabilir: en eski KOPRU_BEKLEYEN_UST başvuru gelir). */
  bekleyen: number;
  iller: IlOzeti[];
}
/** Köprü yönetiminin açılışında gelen en çok bekleyen başvuru. */
export const KOPRU_BEKLEYEN_UST = 100;

/** Program içinden yapılmış, onay bekleyen vakıf değişikliği başvurusu. */
export interface Basvurum {
  vakif: Vakif;
  unvan: string;
  /** Kararı kim verecek. */
  onaylayan: 'mudur' | 'yonetici';
  olusturma: string;
}

/**
 * Bir hesabın aynı anda oturum açık tutabildiği bilgisayar sayısı. Yeni bilgisayar onaylanınca fazlalık varsa en uzun
 * süredir bağlanmayan oturum kapanır (onaylayan ve yeni bilgisayar kapanmaz).
 */
export const CIHAZ_UST = 3;
/**
 * Hesabın yeni bilgisayarını onaylayabilen bilgisayar: şu an bağlı ya da son bu kadar gün içinde görülmüş. Böyle bir
 * bilgisayar yoksa yeni giriş başvuru olur (müdür ya da Köprü yönetimi onaylar). Program, hesabı bir bilgisayardan
 * kaldırmadan önce bunu söyler (bkz. client/src/ortak.ts → kaldirmaBilgisi).
 */
export const ONAYCI_GUN = 14;

/** Onaylı cihazda gösterilen giriş isteği. */
export interface CihazIstegi {
  id: number;
  ad: string;
  olusturma: string;
  kod: string;
  /** Hesap sınırda (CIHAZ_UST): istek bu bilgisayardan onaylanırsa oturumu kapanacak bilgisayarın adı. */
  kapanacak?: string;
}

/* ---------- Kişiler ---------- */

export const DURUMLAR = ['cevrimici', 'mesgul', 'disarida', 'cevrimdisi'] as const;
export type Durum = (typeof DURUMLAR)[number];
export const DURUM_ADI: Record<Durum, string> = {
  cevrimici: 'Çevrimiçi',
  mesgul: 'Meşgul',
  disarida: 'Dışarıda',
  cevrimdisi: 'Çevrimdışı',
};

export interface Kisi {
  id: number;
  ad: string;
  soyad: string;
  unvan: string;
  vakif: Vakif;
  /** Profil fotoğrafı sürümü; 0 = fotoğraf yok. Değişince önbellekteki fotoğraf yenilenir. */
  foto: number;
}

/** Profil fotoğrafı: istemcide 256×256 JPEG'e küçültülür; sunucu en çok bu kadarını kabul eder. */
export const FOTO_UST_SINIR = 300 * 1024;

/** Herkes herkese yazabilir; favori yalnızca kişinin kendi listesidir, engel mesajı ve durumu keser. */
export interface ListeKisi extends Kisi {
  favori: boolean;
  /** Bakan kişi bu kişiyi engellemiş. */
  engelli: boolean;
  /** Bu kişi bakanı engellemişse her zaman 'cevrimdisi'. */
  durum: Durum;
  durum_mesaji: string;
  /** Çevrimdışıyken son görülme zamanı (ISO); bilinmiyorsa ya da engelliyse null. */
  son_gorulme: string | null;
}

export interface DurumBilgisi {
  kullanici_id: number;
  durum: Durum;
  mesaj: string;
  son_gorulme: string | null;
}

export interface CihazAnahtari {
  cihaz_id: number;
  kullanici_id: number;
  /** Signal kimlik anahtarı (base64): güvenlik numarası ve değişiklik uyarısı için. */
  kimlik_pub: string;
}

/** Oturum kurmak için bir cihazın paketi; tek kullanımlık ön anahtar bittiyse onanahtar yoktur. */
export interface CihazPaketi {
  cihaz_id: number;
  kayit_no: number;
  kimlik_pub: string;
  imzali: { id: number; pub: string; imza: string };
  kyber: { id: number; pub: string; imza: string };
  onanahtar: { id: number; pub: string } | null;
}

export interface AramaSonucu {
  kisiler: ListeKisi[];
  vakiflar: (Vakif & { personel_sayisi: number })[];
}

export interface UnvanGrubu {
  unvan: string;
  kisiler: ListeKisi[];
}

/**
 * Vakıf aramasında en çok bu kadar vakıf döner. Bir ildeki bütün vakıflar sığmalı (en kalabalık il İstanbul, 40 vakıf);
 * il adıyla arayan o ilin bütün ilçelerini görür.
 */
export const VAKIF_ARAMA_UST = 100;

/* ---------- Gruplar ---------- */

/** Serbest bir gruptaki en çok üye (mesaj her üyenin her cihazına ayrı şifrelenir). */
export const GRUP_UYE_UST = 50;
/** Bir grup mesajının gidebileceği en çok cihaz (kalabalık vakıf grupları için). */
export const GRUP_KOPYA_UST = 400;
/** Tek mesajla onaylanabilecek en çok zarf; program art arda gelen zarfları en çok bu büyüklükte partilerle işler. */
export const ACK_UST = 500;

/** Grup adı en çok bu kadar karakter olabilir. */
export const GRUP_AD_UST = 60;
const grupAdi = z.string().max(400).transform(gorunmezleriAt).pipe(z.string().trim().min(1).max(GRUP_AD_UST));
export const GrupOlusturSema = z.object({
  ad: grupAdi,
  uyeler: z.array(z.number().int().positive()).min(1).max(GRUP_UYE_UST - 1),
  /** Çoklu sohbet: yöneticisi yok, her üyesi kişi ekleyebilir, kimse çıkarılamaz; penceresini kapatan çıkar. */
  coklu: z.boolean().optional(),
});
/** Bu kadar gün yazılmayan çoklu sohbet sunucudan silinir. */
export const COKLU_SOHBET_GUN = 30;
export const GrupAdSema = z.object({ ad: grupAdi });
export const GrupUyeSema = z.object({ kullanici_id: z.number().int().positive() });

export interface Grup {
  id: number;
  ad: string;
  /**
   * Göreve bağlı grup: üyeleri vakfın personelidir (`mudurler` ise ildeki vakıfların müdürleri), kendiliğinden güncellenir;
   * ayrılınamaz, yönetilemez.
   */
  vakif: boolean;
  /** İl grubu. Bu alanı bilmeyen 0.1.101 ve öncesi il grubunu vakıf grubu gibi gösterir; onların sakladığı listede yoktur. */
  mudurler?: boolean;
  /** Tek seferlik çoklu sohbet: yöneticisi yok, her üyesi kişi ekleyebilir, penceresini kapatan çıkar. */
  coklu: boolean;
  /** Bakan kişi bu grubun yöneticisi mi (üye ekler, çıkarır, adını değiştirir). */
  yonetici: boolean;
  uye_sayisi: number;
}

export interface GrupUyesi extends ListeKisi {
  yonetici: boolean;
}

export interface GrupAyrinti extends Grup {
  uyeler: GrupUyesi[];
}

/**
 * Sohbet kimliği: kişilerle sohbette kişinin kimliği (pozitif), grup sohbetinde grubun kimliğinin eksilisi.
 * İstemcide geçmiş, okunmamış sayısı ve pencereler bu tek sayıyla tutulur.
 */
export const grupSohbeti = (grupId: number) => -grupId;
export const grupMu = (sohbetId: number) => sohbetId < 0;
/** grupSohbeti'nin tersi; yalnızca grupMu(sohbetId) ise anlamlıdır. */
export const sohbetGrubu = (sohbetId: number) => -sohbetId;

/* ---------- Köprü yöneticileri ---------- */

/**
 * Yönetici yetkileri. Kurucu tektir ve her şeyi yapar; genel yöneticiyi yalnızca o, il ve duyuru sorumlusunu o ya da
 * genel yönetici atar. İl merkezinin müdürü atanmasa da kendi ilinin il sorumlusudur (bkz. ilMerkeziMi).
 * duyuru: herkese, ünvanlara, vakıflara duyuru yazar ve altındakilerin duyurusunu kaldırır.
 * uyelik: müdür belirler, müdür daveti üretir, müdürü olmayan vakıfların başvurularına bakar, üyeleri yönetir.
 * iller: yetkinin geçerli olduğu iller; null ise bütün Türkiye.
 */
export interface Yetki {
  kurucu: boolean;
  duyuru: boolean;
  uyelik: boolean;
  iller: string[] | null;
}
export const YETKISIZ: Yetki = { kurucu: false, duyuru: false, uyelik: false, iller: null };

/** Yönetici atanırken seçilen şablonlar: genel yönetici (Türkiye), il sorumlusu (seçilen iller), duyuru sorumlusu (yalnızca duyuru). */
export const YONETICI_SABLONLARI = ['genel', 'il', 'duyuru'] as const;
export type YoneticiSablonu = (typeof YONETICI_SABLONLARI)[number];
export const SABLON_ADI: Record<YoneticiSablonu | 'kurucu', string> = {
  kurucu: 'Kurucu',
  genel: 'Genel yönetici',
  il: 'İl sorumlusu',
  duyuru: 'Duyuru sorumlusu',
};
export const sablonu = (y: Yetki): YoneticiSablonu | 'kurucu' | null =>
  y.kurucu ? 'kurucu' : y.uyelik ? (y.iller ? 'il' : 'genel') : y.duyuru ? 'duyuru' : null;

/**
 * Yetki derecesi. Kişi yalnızca derecesi kendisininkinden küçük olanın yetkisini, müdürlüğünü, bilgisini ve üyeliğini
 * değiştirir, başvurusuna karar verir, duyurusunu kaldırır; yalnızca kendisininkinden küçük derecede yetki verir.
 * Eşitine ve üstüne dokunamaz. Sunucudaki karşılığı `etkin_yetki` görünümünün `derece` sütunudur.
 */
export const DERECE = { kurucu: 4, genel: 3, il: 2, duyuru: 2, mudur: 1, uye: 0 } as const;
/** Yönetici yetkisinin derecesi (müdürlük katılmaz: yetkisi olmayan müdür için 0). */
export const yetkiDerecesi = (y: Yetki): number => DERECE[sablonu(y) ?? 'uye'];
/**
 * İlin merkez vakfı (Kocaeli SYDV, Ardahan SYDV): adı ilin adıyla aynı olan vakıf; her ilde bir tane vardır. Müdürü o ilin
 * il sorumlusudur, bu yüzden müdürünü genel yönetici belirler.
 */
export const ilMerkeziMi = (v: { ad: string; il: string }) => v.ad === v.il;
/** İl adı (vakıf tablosundaki `il`); sunucu ayrıca vakıfların illeri arasında olduğuna bakar. */
const IlAdi = z.string().trim().min(1).max(40);
/** `sablon: null` yetkiyi kaldırır. İl sorumlusunda en az bir il gerekir; duyuru sorumlusunda il verilmezse bütün Türkiye. */
export const YoneticiAyarSema = z.object({
  sablon: z.enum(YONETICI_SABLONLARI).nullable(),
  iller: z.array(IlAdi).max(81).optional(),
});

export interface YoneticiKisi {
  id: number;
  ad: string;
  soyad: string;
  unvan: string;
  vakif: string;
  /** Yürürlükteki yetki: il merkezinin müdürüne müdürlükle gelen il sorumluluğu dahil. */
  yetki: Yetki;
  /** Kurucunun ya da genel yöneticinin verdiği yetki; yetki formu bunu değiştirir. */
  atanan: Yetki;
  /** Kişi bir ilin merkez vakfının müdürüyse o il: o ilin il sorumluluğu müdürlükle gelir, yetki formundan kaldırılmaz. */
  merkez: string | null;
}
/** Yönetici işlemlerinin kaydı: kurucu hepsini, genel yönetici kendisinin ve altındakilerin işlemlerini görür. */
export interface YoneticiKaydi {
  id: number;
  zaman: string;
  yapan: string;
  islem: string;
  kisi: string | null;
  vakif: string | null;
  ayrinti: string;
}
export interface YoneticilerOzeti {
  yoneticiler: YoneticiKisi[];
  kayit: YoneticiKaydi[];
  /** Seçilebilecek iller. */
  iller: string[];
}

/** Hesabımın cihazı (Ayarlar → Bilgisayarlarım). */
export interface Cihazim {
  id: number;
  ad: string;
  olusturma: string;
  son_gorulme: string | null;
  /** Bu istek hangi cihazdan geldiyse o. */
  bu: boolean;
  /** Şu an sunucuya bağlı (program açık). */
  bagli: boolean;
  /** Köprü en son bu bilgisayarda kullanıldı (PIN girildi): bildirimler ve hatırlatıcı uyarıları yalnızca orada çıkar. */
  etkin: boolean;
}

/* ---------- Duyurular ---------- */

/**
 * herkes, mudurler ve unvan (bütün vakıflarda seçilen ünvanlar: müdürler, inceleme görevlileri, büro görevlileri...): Köprü yönetimi yazar;
 * vakif: müdür kendi vakfına, Köprü yönetimi seçtiği vakfa yazar.
 */
export const DUYURU_HEDEFLERI = ['herkes', 'mudurler', 'unvan', 'vakif'] as const;
export type DuyuruHedefi = (typeof DUYURU_HEDEFLERI)[number];
export const DUYURU_UST = 4000;
/** Duyuruya eklenebilecek dosya sayısı ve dosya başına boyut. Ekler de duyuru gibi şifresiz saklanır. */
export const DUYURU_DOSYA_UST = 5;
export const DUYURU_DOSYA_BOYUT = 20 * 1024 * 1024;
export const ANKET_SECENEK_UST = 10;
export const DuyuruAnketSema = z.object({
  /** Birden çok seçenek işaretlenebilir mi. */
  coklu: z.boolean(),
  secenekler: z.array(z.string().trim().min(1).max(100)).min(2).max(ANKET_SECENEK_UST),
});
export const DuyuruOySema = z.object({ secenekler: z.array(z.number().int().positive()).max(ANKET_SECENEK_UST) });
export const DuyuruSabitSema = z.object({ sabit: z.boolean() });
export const DuyuruDuzenleSema = z.object({ metin: z.string().trim().min(1).max(DUYURU_UST) });
/**
 * Duyurunun süresi (gün): yayınlandığı günden bu kadar gün sonraki günün sonunda (Türkiye saatiyle) kendiliğinden kalkar.
 * Süresiz duyuru yoktur; süre verilmezse DUYURU_VARSAYILAN_GUN.
 */
export const DUYURU_VARSAYILAN_GUN = 30;
export const DUYURU_EN_UZUN_GUN = 365;
/** Duyuru en erken bu kadar dakika, en geç bu kadar gün sonrasına zamanlanır. */
export const DUYURU_ZAMANLAMA_EN_ERKEN_DK = 5;
export const DUYURU_ZAMANLAMA_GUN = 90;
const DuyuruGun = z.number().int().min(1).max(DUYURU_EN_UZUN_GUN);
/** Duyurunun kime gideceği; yazarken ve yazmadan önce kişi sayısını sorarken aynı. */
const DuyuruHedefSema = z.object({
  hedef: z.enum(DUYURU_HEDEFLERI),
  /** hedef 'vakif' iken: yazılacak vakıf. Verilmezse kendi vakfı; başka vakfa yalnızca Köprü yönetimi yazar. */
  vakif_id: z.number().int().positive().optional(),
  /** hedef 'unvan' iken zorunlu: duyurunun gideceği ünvanlar (bir ya da birkaçı). */
  unvanlar: z.array(z.enum(UNVANLAR)).min(1).max(UNVANLAR.length).optional(),
  /**
   * Yalnızca bu illere gider (vakıf hedefinde verilmez). Verilmezse yazanın yetki alanının tamamı: bütün Türkiye ya da
   * il sorumlusunun illeri. İl sorumlusu yalnızca kendi illerinden seçer.
   */
  iller: z.array(IlAdi).min(1).max(81).optional(),
});
export const DuyuruKitleSema = DuyuruHedefSema;
export const DuyuruYazSema = DuyuruHedefSema.extend({
  metin: z.string().trim().min(1).max(DUYURU_UST),
  /** Önceden yüklenmiş ek dosyalar (POST /api/duyuru/dosya). */
  dosyalar: z.array(z.string().uuid()).max(DUYURU_DOSYA_UST).optional(),
  /** Listenin başında tutulur. */
  sabit: z.boolean().optional(),
  /** Süre (gün); verilmezse DUYURU_VARSAYILAN_GUN. */
  bitis_gun: DuyuruGun.optional(),
  /** "Okudum" onayı istenir: duyuruyu açmak okundu saymaz, kişi düğmeye basar. */
  onay: z.boolean().optional(),
  /** "Önemli" işareti: listede ve bildirimde öne çıkar. */
  onemli: z.boolean().optional(),
  anket: DuyuruAnketSema.optional(),
  /** Zamanlanmış yayın: duyuru bu anda yayınlanır ve hedefine o zaman bildirilir; o zamana dek yalnızca yazan görür. */
  yayin: z.string().datetime({ offset: true }).optional(),
});
/** Süreyi değiştirir: bugünden (zamanlanmış duyuruda yayın gününden) bu kadar gün sonraki günün sonunda kalkar. */
export const DuyuruBitisSema = z.object({ gun: DuyuruGun });
export type DuyuruEk = {
  vakif_id?: number;
  unvanlar?: Unvan[];
  iller?: string[];
  sabit?: boolean;
  bitis_gun?: number;
  onay?: boolean;
  onemli?: boolean;
  anket?: z.infer<typeof DuyuruAnketSema>;
  yayin?: string;
};

export interface DuyuruDosyasi {
  id: string;
  ad: string;
  boyut: number;
}
/** Anket oyları gizlidir: kimin neyi seçtiği hiçbir yerde gösterilmez, yalnızca sayılar. */
export interface DuyuruAnketi {
  coklu: boolean;
  /** `oy`: oy vermeden önce null (sonuçlar oy verince görünür); yazan ve yöneten her zaman görür. */
  secenekler: { id: number; metin: string; oy: number | null }[];
  /** Benim seçtiklerim. */
  oyum: number[];
  katilan: number | null;
}
/** Kimin okuduğu, kimin okumadığı: yazana ve duyuruyu yönetebilen yöneticiye. */
export interface DuyuruOkuma {
  okuyanlar: { ad: string; soyad: string; unvan: string; vakif: string; zaman: string }[];
  /** En çok 300 kişi; tamamı `okumayan_sayisi`. */
  okumayanlar: { ad: string; soyad: string; unvan: string; vakif: string }[];
  okumayan_sayisi: number;
}

/** Duyurular uçtan uca şifreli değildir (sunucuda saklanır); karşılığında kaç kişinin okuduğu bilinir. */
export interface Duyuru {
  id: number;
  hedef: DuyuruHedefi;
  /** hedef 'vakif' ise vakfın adı. */
  hedef_vakif: string | null;
  /** hedef 'unvan' ise ünvanlar. */
  hedef_unvanlar: string[] | null;
  /** Yalnızca bu illere gider (yazan seçti ya da il sorumlusunun illeri); null ise il sınırı yok. */
  hedef_iller: string[] | null;
  /** Sade biçim taşıyabilir: **kalın**, satır başında "- " ya da "1. " ile liste; bağlantılar kendiliğinden tanınır. */
  metin: string;
  zaman: string;
  /** Yazan metni sonradan değiştirdiyse zamanı. */
  duzenlendi: string | null;
  yazan: { id: number; ad: string; soyad: string; unvan: string; vakif: string };
  benim: boolean;
  okundu: boolean;
  dosyalar: DuyuruDosyasi[];
  sabit: boolean;
  /**
   * Kendiliğinden kalkacağı an: son gününün bitimi (Türkiye saatiyle gece yarısı). Eski sunucular süresiz duyuruda null
   * gönderirdi; artık her duyurunun süresi vardır.
   */
  bitis: string;
  /** "Okudum" onayı istenir. */
  onay: boolean;
  /** Yazan "önemli" olarak işaretledi. */
  onemli: boolean;
  /**
   * Bakan kişi duyuruyu yönetebilir (yetkisi süren yazan, kapsamındaki yönetici ya da yazanının yetkisi kalmamış vakıf
   * duyurusunda vakfın müdürü): kaldırır, sabitler, okuma listesini görür.
   */
  yonetir: boolean;
  anket: DuyuruAnketi | null;
  /** Okuyan ve hedefteki kişi sayısı: yalnızca yönetebilene. */
  okuyan: number | null;
  hedef_sayisi: number | null;
  /** Zamanlanmış ve henüz yayınlanmamış duyurunun yayın zamanı; böyle bir duyuruyu yalnızca yazan görür. */
  yayin: string | null;
  /** Okumayanlara son hatırlatmanın zamanı: yalnızca yönetebilene. */
  hatirlatildi: string | null;
}
/** Okumayanlara hatırlatma, duyuru başına bu kadar saatte bir gönderilebilir. */
export const DUYURU_HATIRLATMA_SAAT = 24;

/**
 * Duyuru olayının, alıcının okunmamış duyurularına etkisi. Program zildeki sayıyı bununla, liste istemeden günceller;
 * listeyi yalnızca duyuru paneli açıkken ister. Böylece herkese giden bir duyuruda bütün programlar aynı anda liste istemez.
 * İkisi de yoksa okunmamışlar değişmemiştir (sabitleme, onaysız duyurunun düzeltilmesi, anket oyu).
 */
export interface DuyuruDegisimi {
  /** Bu duyuru alıcı için okunmamış oldu: yeni geldi ya da "okudum" onayı istenen metni değişti. */
  okunmamis?: number;
  /** Bunlar artık okunmamış değil: alıcı okudu (başka bilgisayarında da olabilir) ya da duyuru kaldırıldı. */
  okunan?: number[];
}

/* ---------- WebSocket ---------- */

export const IstemciMesajSema = z.discriminatedUnion('t', [
  z.object({
    t: z.literal('zarf_gonder'),
    /** Mesajın tüm kopyaları için ortak kimlik (istemci üretir). */
    mesaj_id: z.string().uuid(),
    alici_kullanici_id: z.number().int().positive(),
    kopyalar: z
      .array(z.object({ cihaz_id: z.number().int().positive(), govde: z.string().min(1).max(64_000) }))
      .min(1)
      .max(50),
  }),
  /** Grup mesajı: her üyenin her cihazı (ve gönderenin diğer cihazları) için ayrı şifrelenmiş kopya. */
  z.object({
    t: z.literal('grup_gonder'),
    mesaj_id: z.string().uuid(),
    grup_id: z.number().int().positive(),
    kopyalar: z
      .array(z.object({ cihaz_id: z.number().int().positive(), govde: z.string().min(1).max(64_000) }))
      .min(1)
      .max(GRUP_KOPYA_UST),
  }),
  z.object({ t: z.literal('ack'), zarf_idler: z.array(z.number().int().positive()).min(1).max(ACK_UST) }),
  z.object({ t: z.literal('durum'), durum: z.enum(DURUMLAR), mesaj: z.string().max(140).default('') }),
  /**
   * Bu bilgisayar bir süredir kullanılmıyor (ya da yeniden kullanılıyor). Hesabın seçili durumunu değiştirmez: sunucu,
   * Çevrimiçi seçili hesabı ancak bağlı bütün bilgisayarları boştaysa "Dışarıda" gösterir. Yeni bağlantı boşta değildir.
   */
  z.object({ t: z.literal('bosta'), bosta: z.boolean() }),
  /**
   * Köprü bu bilgisayarda kullanılmaya başlandı (PIN girildi): hesabın etkin bilgisayarı bu olur, öteki bilgisayarlar
   * kilitlenir ve bildirim göstermez (bkz. `etkin_cihaz`).
   */
  z.object({ t: z.literal('etkin') }),
  z.object({ t: z.literal('yaziyor'), kullanici_id: z.number().int().positive() }),
  z.object({ t: z.literal('grup_yaziyor'), grup_id: z.number().int().positive() }),
  /** Durumu izlenecek kişiler (favoriler ve sohbet edilenler); öncekinin yerine geçer. */
  z.object({ t: z.literal('izle'), kullanici_idler: z.array(z.number().int().positive()).max(2000) }),
]);
export type IstemciMesaj = z.infer<typeof IstemciMesajSema>;

/** cihaz_eski: alıcının cihaz listesi değişti, anahtarlar yenilenip yeniden denenir; engelli: iletişim engelli. */
/** grup_disi: gönderen artık bu grubun üyesi değil. */
/** yavas: gönderim sınırı aşıldı; mesaj kuyrukta kalır, bir süre sonra yeniden denenir. */
export type SunucuHataKodu = 'cihaz_eski' | 'engelli' | 'grup_disi' | 'yavas';

/**
 * Bu cihaz sunucuda iptal edildi (başka cihazdan kaldırıldı, kişi vakıftan çıkarıldı, PIN hakkı bitti): istemci
 * yerel kimliğini ve geçmişini yalnızca bu yanıtta siler. REST'te 401 gövdesinin `kod` alanı, WebSocket'te kapanış kodu.
 */
export const CIHAZ_IPTAL = 'cihaz_iptal';
export const WS_CIHAZ_IPTAL = 4001;
/**
 * Bu cihazın oturumu uzun süre bağlanmadığı için kapandı (bakım temizliği, güvenlik iptali değil): istemci yalnızca
 * oturumunu kapatır; yerel geçmişi ve hatırlatıcıları saklar, aynı kişi yeniden giriş yapınca geri açar. Bu kodları
 * bilmeyen eski program (0.1.88 ve öncesi) hiçbir şey silmez, güncellenene dek bağlanamaz.
 */
export const CIHAZ_SURESI = 'cihaz_suresi';
export const WS_CIHAZ_SURESI = 4002;
/** Sunucu kapanırken (yeniden başlatma, güncelleme) açık bağlantıları bu kodla kapatır; program dönüşünü zamana yayar. */
export const WS_SUNUCU_KAPANIYOR = 1001;
/**
 * Program, WebSocket bağlantısını açarken kendi sürümünü bu başlıkta bildirir (0.1.82'den beri). Sunucu bilgisayar
 * başına son bildirileni tutar; yönetim paneli sürüm başına bilgisayar sayısını gösterir.
 */
export const SURUM_BASLIGI = 'x-surum';
/** Bildirilen sürümün biçimi: yayın sürümleri gibi üç sayı. Buna uymayan değer yok sayılır. */
export const SURUM_BICIM = /^\d{1,4}\.\d{1,4}\.\d{1,4}$/;

export type SunucuMesaj =
  | {
      t: 'zarf';
      id: number;
      mesaj_id: string;
      gonderen_kullanici_id: number;
      gonderen_cihaz_id: number;
      /** Sohbetin karşı tarafı (kendi diğer cihazından gelen kopyada alıcı kişi). */
      sohbet_kullanici_id: number;
      /** Grup mesajında grubun kimliği (o zaman sohbet_kullanici_id anlamsızdır). */
      grup_id?: number;
      govde: string;
      zaman: string;
    }
  /** Grubun adı ya da üyeleri değişti (çıkarılan kişiye de gider). */
  | { t: 'grup_degisti'; grup_id: number }
  /**
   * Duyurular değişti; `yeni` doluysa bana yeni bir duyuru geldi (bildirim gösterilir). `hatirlatma`: yeni değil, okumadığım
   * bir duyuru için yazanın hatırlatması.
   */
  | ({ t: 'duyuru'; yeni?: { yazan: string; metin: string; hatirlatma?: boolean; onemli?: boolean } } & DuyuruDegisimi)
  | { t: 'gonderildi'; mesaj_id: string }
  /** kod: istemcinin karar verdiği hata türü (mesaj metni yalnızca gösterim içindir). */
  | { t: 'hata'; mesaj: string; mesaj_id?: string; kod?: SunucuHataKodu }
  | ({ t: 'durum' } & DurumBilgisi)
  | { t: 'durumlar'; liste: DurumBilgisi[] }
  /** grup_id: yazan kişi bu grupta yazıyor (yoksa bana yazıyor). */
  | { t: 'yaziyor'; kullanici_id: number; grup_id?: number }
  | { t: 'cihazlar_degisti'; kullanici_id: number }
  /** Hesaba yeni bir cihaz eklenmek istiyor; onaylı cihazlar istekleri gösterir. */
  | { t: 'cihaz_onay_istegi' }
  /** Müdüre: vakfına başvuru geldi ya da biri davet koduyla katıldı. */
  /** vakif: yalnızca Köprü yöneticisine giden bildirimde (müdürü olmayan vakıf) dolu. */
  | { t: 'yonetim'; olay: 'basvuru' | 'katildi'; ad: string; vakif?: string }
  /** Yayındaki program sürümü: bağlanınca ve yeni sürüm yayınlanınca gönderilir. */
  | { t: 'surum'; surum: string }
  /**
   * Hesabın etkin bilgisayarı (en son PIN girilen): bağlanınca, bekleyen zarflardan önce, ve değişince hesabın bağlı
   * bütün bilgisayarlarına gider. `null`: etkin bilgisayar yok (hiç seçilmedi ya da oturumu kapandı); o zaman hepsi etkin
   * davranır.
   */
  | { t: 'etkin_cihaz'; cihaz_id: number | null; ad: string | null }
  | { t: 'profil_degisti'; kisi: Kisi }
  /**
   * Kişisel veri başvurusu: `basvuru` veri sorumlusuna (kurucu) yeni başvuru geldiğini, `cevap` başvurana cevabın
   * yazıldığını bildirir. İçerik taşımaz; program profilini yeniler (bkz. Ben.kvkk_yanit, Ben.kvkk_bekleyen).
   */
  | { t: 'kvkk'; olay: 'basvuru' | 'cevap' };

/* ---------- Uçtan uca şifreli içerik (sunucu görmez) ---------- */

export interface DosyaBilgisi {
  dosya_id: string;
  ad: string;
  boyut: number;
  /** secretstream anahtarı, base64 */
  anahtar: string;
  /** düz içeriğin SHA-256'sı, hex */
  sha256: string;
  /**
   * Fotoğrafın küçük önizlemesi (JPEG, base64): gönderen program resmi küçültüp mesaja koyar. Mesajın geri kalanı gibi
   * uçtan uca şifreli gider; sunucu görmez. Bu alanı bilmeyen eski sürüm dosyayı adıyla, kart olarak gösterir.
   */
  onizleme?: string | undefined;
}

/**
 * Önizlemenin base64 uzunluğu (yaklaşık 6 KB'lık resim). Mesaj her alıcının her cihazına ayrı şifrelenir ve sunucu
 * şifreli gövdeyi 64 000 karakterle sınırlar; kalabalık grupta da mesaj küçük kalmalıdır.
 */
export const ONIZLEME_UST = 8192;
/** Önizleme yalnızca JPEG'dir (base64'ü "/9j/" ile başlar). */
export const ONIZLEME_BICIM = /^\/9j\/[A-Za-z0-9+/]+={0,2}$/;

/** Yanıtlanan mesajın özeti: alıcıda o mesaj olmasa da alıntı gösterilebilsin diye içerikte taşınır. */
export interface YanitBilgisi {
  mesaj_id: string;
  ozet: string;
  /** Yanıtlanan mesajı yazan kişi. */
  gonderen_kullanici_id: number;
}

export const YANIT_OZET_UST = 200;

/** Gönderilen bir metin mesajı bu süre içinde düzenlenebilir (WhatsApp'taki gibi 15 dakika). */
export const DUZENLEME_SURESI_MS = 15 * 60 * 1000;

/** Gönderilen bir mesaj bu süre içinde herkesten silinebilir (Signal'deki gibi 24 saat). */
export const SILME_SURESI_MS = 24 * 60 * 60 * 1000;

export type IcerikTuru =
  /** iletildi: başka bir sohbetten iletildi (alıcıda "İletildi" yazar). */
  | { tur: 'metin'; metin: string; yanit?: YanitBilgisi; iletildi?: boolean }
  /** Mesaja bırakılan ifade (tepki); boş ifade öncekini kaldırır. */
  | { tur: 'ifade'; hedef_mesaj_id: string; ifade: string }
  /** Gönderenin kendi metin mesajının yeni hali. */
  | { tur: 'duzenle'; hedef_mesaj_id: string; metin: string }
  /** Gönderen kendi mesajını herkesten sildi (SILME_SURESI_MS içinde); alıcıda yerine "Bu mesaj silindi" kalır. */
  | { tur: 'sil'; hedef_mesaj_id: string }
  | { tur: 'dosya'; dosya: DosyaBilgisi; iletildi?: boolean }
  /**
   * grup: mesajlar bu gruptadır. Grup mesajının teslim/okundu bilgisi bütün gruba değil, yalnızca mesajı
   * yazana (kişisel kanaldan) gider; yazan kişi üye üye toplar.
   */
  | { tur: 'okundu'; mesaj_idler: string[]; grup?: number | undefined }
  /** Alıcı cihaz mesajı aldı (sunucuya değil, kişiye ulaştı). */
  | { tur: 'teslim'; mesaj_idler: string[]; grup?: number | undefined }
  /**
   * Alıcı cihaz bu mesajı çözemedi (Signal oturumu bozulmuş) ve o cihazla oturumunu sıfırladı. Mesajı şifreleyen cihaz
   * (cihaz_id) yeniden gönderir; kişisel kanaldan gelir, grup mesajıysa grubu belirtir.
   */
  | { tur: 'cozulemedi'; hedef_mesaj_id: string; cihaz_id: number; grup?: number | undefined }
  /**
   * Kendi cihazımdan kendi yeni cihazıma: mesaj geçmişinin şifreli paketi sunucudadır (dosya olarak), anahtarı buradadır.
   * Yalnızca aynı kullanıcının cihazından gelirse ve hedef bu cihazsa işlenir.
   * tasinma: gönderen bilgisayar artık kullanılmayacak; hedef, paketi içe aldıktan sonra onun oturumunu kapatır.
   */
  | { tur: 'gecmis'; hedef_cihaz_id: number; dosya: { dosya_id: string; anahtar: string }; tasinma?: boolean }
  /**
   * Kendi cihazımdan kendi öteki cihazlarıma: uzun süre kapalı kaldım, `sonra` anından beri kaçırdığım mesajları
   * gönderin. Tanınan bir cihazdan gelen isteği alan cihaz geçmiş paketiyle (gecmis) yanıt verir.
   */
  | { tur: 'gecmis_iste'; sonra: string }
  /**
   * Kendi cihazımdan kendi öteki cihazlarıma: hatırlatıcılarda değişiklik (eklenen ya da değişen kayıtlar, silinenlerin
   * izi). Kayıtların biçimini alan program denetler; yalnızca aynı kullanıcının cihazından gelirse işlenir.
   */
  | { tur: 'hatirlatici'; kayitlar: unknown[]; silinenler: { id: string; zaman: number }[] };

export type Icerik = IcerikTuru & {
  mesaj_id: string;
  gonderen_kullanici_id: number;
  /** Grup mesajında gönderenin kendisi (eski sürümler grup mesajını kişisel sohbet sanmasın diye). */
  sohbet_kullanici_id: number;
  /** Grup mesajında grubun kimliği; zarftaki grup_id ile aynı olmalıdır. */
  grup_id?: number | undefined;
  zaman: string;
};

/** Cloudflare ücretsiz planı istek başına 100 MB'a izin verir; şifreleme payı için 95 MB. */
export const DOSYA_UST_SINIR = 95 * 1024 * 1024;

/** Bir teslim / okundu bildiriminde en çok bu kadar mesaj kimliği bulunur. */
export const TOPLU_UST = 500;

/** Bir hatırlatıcı eşitleme mesajında en çok bu kadar kayıt ve iz bulunur (gönderen, zarf boyuna göre de böler). */
export const HATIRLATICI_PARCA_UST = 500;

/**
 * Şifresi çözülen içeriğin biçimi. Yazışılan kişi (ya da bozuk bir istemci) her şeyi gönderebilir:
 * bu şemaya uymayan içerik işlenmeden atılır.
 */
const mesajIdleri = z.array(z.string().uuid()).min(1).max(TOPLU_UST);
export const IcerikSema = z
  .discriminatedUnion('tur', [
    z.object({
      tur: z.literal('metin'),
      metin: z.string().min(1).max(10_000),
      yanit: z
        .object({
          mesaj_id: z.string().uuid(),
          ozet: z.string().max(YANIT_OZET_UST),
          gonderen_kullanici_id: z.number().int().positive(),
        })
        .optional(),
      iletildi: z.boolean().optional(),
    }),
    // Yalnızca emoji (birleşik emojiler birkaç karakter tutar): yazı, rakam, noktalama ya da satır sonu değil.
    z.object({
      tur: z.literal('ifade'),
      hedef_mesaj_id: z.string().uuid(),
      ifade: z
        .string()
        .max(16)
        .regex(/^[\p{Extended_Pictographic}\u200d\p{Emoji_Modifier}\ufe0f]*$/u)
        .refine((s) => [...new Intl.Segmenter().segment(s)].length <= 1, 'Tek bir ifade olmalı'),
    }),
    z.object({ tur: z.literal('duzenle'), hedef_mesaj_id: z.string().uuid(), metin: z.string().min(1).max(10_000) }),
    z.object({ tur: z.literal('sil'), hedef_mesaj_id: z.string().uuid() }),
    z.object({
      tur: z.literal('dosya'),
      dosya: z.object({
        dosya_id: z.string().uuid(),
        // Görünmez karakterler atılır: yön işaretiyle "rapor[RLO]fdp.exe" adı ekranda "raporexe.pdf" görünmesin.
        ad: z.string().max(255).transform(gorunmezleriAt).pipe(z.string().min(1)),
        boyut: z.number().int().nonnegative().max(DOSYA_UST_SINIR),
        anahtar: z.string().min(1).max(200),
        sha256: z.string().regex(/^[0-9a-f]{64}$/),
        onizleme: z.string().max(ONIZLEME_UST).regex(ONIZLEME_BICIM).optional(),
      }),
      iletildi: z.boolean().optional(),
    }),
    z.object({ tur: z.literal('okundu'), mesaj_idler: mesajIdleri, grup: z.number().int().positive().optional() }),
    z.object({ tur: z.literal('teslim'), mesaj_idler: mesajIdleri, grup: z.number().int().positive().optional() }),
    z.object({
      tur: z.literal('cozulemedi'),
      hedef_mesaj_id: z.string().uuid(),
      cihaz_id: z.number().int().positive(),
      grup: z.number().int().positive().optional(),
    }),
    z.object({
      tur: z.literal('gecmis'),
      hedef_cihaz_id: z.number().int().positive(),
      dosya: z.object({ dosya_id: z.string().uuid(), anahtar: z.string().min(1).max(200) }),
      tasinma: z.boolean().optional(),
    }),
    z.object({ tur: z.literal('gecmis_iste'), sonra: z.string().datetime() }),
    z.object({
      tur: z.literal('hatirlatici'),
      kayitlar: z.array(z.unknown()).max(HATIRLATICI_PARCA_UST),
      silinenler: z.array(z.object({ id: z.string().min(1).max(64), zaman: z.number().int().nonnegative() })).max(HATIRLATICI_PARCA_UST),
    }),
  ])
  .and(
    z.object({
      mesaj_id: z.string().uuid(),
      gonderen_kullanici_id: z.number().int().positive(),
      sohbet_kullanici_id: z.number().int().positive(),
      grup_id: z.number().int().positive().optional(),
      zaman: z.string().datetime(),
    }),
  );
// Şema ile tip aynı kalmalı: biri değişip diğeri unutulursa derleme hata verir.
type IcerikSemaTipi = z.infer<typeof IcerikSema>;
export const ICERIK_SEMA_UYUMLU: [IcerikSemaTipi] extends [Icerik] ? ([Icerik] extends [IcerikSemaTipi] ? true : false) : false = true;

/* ---------- Türkçe arama normalizasyonu ---------- */

/** Türkçe ve şapkalı harflerin aramadaki karşılığı (harf başına bir harf). */
export const KATLA: Record<string, string> = { ç: 'c', ğ: 'g', ı: 'i', ö: 'o', ş: 's', ü: 'u', â: 'a', î: 'i', û: 'u' };

/** "İnceleme Görevlisi" → "inceleme gorevlisi". Arama hem sorguda hem kayıtta bunu kullanır. */
export function aramaMetni(s: string): string {
  return s
    .toLocaleLowerCase('tr-TR')
    .replace(/[çğıöşüâîû]/g, (h) => KATLA[h] ?? h)
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9 ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Vakıf personel listesinde ünvan sırası (UNVANLAR ile aynı); eski kayıtlardaki başka ünvanlar sona düşer. */
const UNVAN_SIRASI: RegExp[] = [/mudur/, /inceleme/, /buro/, /yardimci hizmet/, /gecici/, /frit/];

export function unvanSirasi(unvan: string): number {
  const a = aramaMetni(unvan);
  const i = UNVAN_SIRASI.findIndex((d) => d.test(a));
  return i === -1 ? UNVAN_SIRASI.length : i;
}
