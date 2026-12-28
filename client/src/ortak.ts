import type {
  AramaSonucu,
  Basvurum,
  CihazIstegi,
  Cihazim,
  DosyaBilgisi,
  Duyuru,
  DuyuruDegisimi,
  DuyuruEk,
  DuyuruHedefi,
  DuyuruOkuma,
  Grup,
  GrupAyrinti,
  BasvuruBilgi,
  Durum,
  Kisi,
  KisiBilgi,
  KopruYonetimOzeti,
  KvkkBasvuru,
  KvkkBasvuruKaydi,
  KvkkTur,
  ListeKisi,
  Unvan,
  UnvanGrubu,
  VakifSecenegi,
  Yetki,
  YoneticiOzeti,
  YoneticiSablonu,
  YoneticilerOzeti,
  YonetimOzeti,
} from '@sydv/shared';
import type { Hatirlatici, HatirlaticiGirdi } from './hatirlatma';
import type { KaldirmaBilgisi } from './kaldirma';

/** Ana süreç ile pencereler arasındaki tipler. */

/**
 * gonderildi: sunucuya ulaştı; teslim: alıcının cihazına ulaştı; okundu: alıcı sohbeti açtı.
 * bekliyor: alıcının (grupta diğer üyelerin) Köprü'ye girmiş hiçbir bilgisayarı yok; mesaj bu bilgisayarda bekler,
 * alıcı giriş yapınca kendiliğinden gönderilir (bkz. MesajHatti).
 */
export type MesajDurumu = 'gonderiliyor' | 'bekliyor' | 'gonderildi' | 'teslim' | 'okundu' | 'hata';

/** "bekliyor" durumundaki mesaj yazıldıktan sonra en çok bu kadar gün bekler; sonra "gönderilemedi" olur (kişi dönmeyebilir). */
export const ALICI_BEKLEME_GUN = 7;

/** Giden mesaj henüz sunucuya ulaşmadı: bu bilgisayardan başka hiçbir yerde yok. */
export const ulasmadi = (d: MesajDurumu) => d === 'gonderiliyor' || d === 'bekliyor' || d === 'hata';

export interface GecmisKayit {
  mesaj_id: string;
  yon: 'gelen' | 'giden' | 'bilgi';
  zaman: string;
  durum: MesajDurumu;
  metin?: string;
  dosya?: Omit<DosyaBilgisi, 'anahtar' | 'sha256'>;
  /** Grup sohbetinde gelen mesajı yazan üye. */
  gonderen?: number;
  /**
   * Yanıtlanan mesajın alıntısı; kimden: alıntılanan mesajı kim yazdı (grupta başkasıysa kimden_id). Alıntı bu bilgisayardaki
   * asıl mesajdan kurulur. `yok`: asıl mesaj burada bulunamadı; özet ve yazan, yanıtı gönderenin bildirdiğidir, doğrulanamaz.
   */
  yanit?: { mesaj_id: string; ozet: string; kimden: 'ben' | 'karsi'; kimden_id?: number; yok?: true };
  /** Mesaja bırakılan ifadeler (kişi başına bir tane). */
  ifadeler?: Ifadeler;
  /** Mesaj düzenlendiyse son düzenlemenin zamanı. */
  duzenlendi?: string;
  /** Gruba gönderdiğim mesaj kime ulaştı, kim okudu (üye kimliği → durum). */
  uyeler?: UyeDurumlari;
  /** Yazan herkesten sildi: içerik silinmiştir, yerinde "Bu mesaj silindi" yazar. */
  silindi?: boolean;
  /** Başka bir sohbetten iletildi. */
  iletildi?: boolean;
}

/** Bir mesaj aynı anda en çok bu kadar sohbete iletilir (WhatsApp'taki gibi). */
export const ILETME_UST = 5;

/** Yazma alanının üstünde bekletilip bir seferde gönderilebilen dosya sayısı. */
export const DOSYA_ADET_UST = 10;

/** Panodan yapıştırılan içerik (ekran görüntüsü) bu boyutu aşamaz; baytları pencereden ana sürece taşınır. */
export const YAPISTIRMA_UST = 25 * 1024 * 1024;

/** Balonda önizlemesiyle görünen ve tıklanınca Köprü'nün fotoğraf penceresinde açılan fotoğraf türleri (uzantı → içerik türü). Diğer dosyalar yalnızca kaydedilir. */
const GORUNTU_TURLERI: Record<string, string> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  gif: 'image/gif',
  webp: 'image/webp',
  bmp: 'image/bmp',
};
/** Önizlemesi çıkarılan ve fotoğraf penceresinde (bellekte çözülerek) açılan fotoğrafın en büyük boyutu; daha büyüğü Windows'ta açılır ya da kaydedilir. */
export const GORUNTU_UST = 30 * 1024 * 1024;
/** Dosya adına göre içerik türü; fotoğraf değilse undefined. */
export const goruntuTuru = (ad: string): string | undefined => GORUNTU_TURLERI[ad.slice(ad.lastIndexOf('.') + 1).toLowerCase()];

/** Sohbet penceresinde eklenip gönderilmeyi bekleyen dosya (pencereden preload'a). */
interface EklenenDosya {
  /** Yüklemenin kimliği (UUID): ilerleme ve iptal bununla izlenir. */
  id: string;
  dosya: File;
  /** Fotoğrafın küçültülmüş önizlemesi (JPEG, base64); bkz. DosyaBilgisi.onizleme. */
  onizleme?: string | undefined;
}

/**
 * Aynı dosyanın preload'dan ana sürece taşınan hali: yol gerçek dosyadan preload'da çözülür (sayfa yol veremez);
 * yolu olmayan içerik (panodan yapıştırılan ekran görüntüsü) baytlarıyla gelir.
 */
export interface TasinanDosya {
  id: string;
  yol?: string;
  ad?: string;
  veri?: Uint8Array;
  onizleme?: string | undefined;
}

/** Gönderilmeyi bekleyen ya da yüklenen dosya: sohbet penceresi ilerlemeyi ve iptal düğmesini bundan çizer. */
export interface Yukleme {
  id: string;
  ad: string;
  boyut: number;
  /** Yüklenen kısım, 0-100. */
  yuzde: number;
  durum: 'sirada' | 'yukleniyor' | 'hata';
  hata?: string;
}

export type UyeDurumlari = Record<string, 'teslim' | 'okundu'>;

/** Kim → ifade. Kim: 'ben', kişisel sohbette 'karsi', grup sohbetinde üyenin kimliği. */
export type Ifadeler = Record<string, string>;

/** Mesaja bırakılabilen hazır ifadeler (WhatsApp'taki gibi). */
export const HAZIR_IFADELER = ['👍', '❤️', '😂', '😮', '😢', '🙏'] as const;

/**
 * giris: üyelik formu (T.C., ad, ünvan, davet kodu ya da vakıf); pin_olustur: girişten sonra PIN belirlenir;
 * kilitli: PIN beklenir (açılışta, bilgisayar boşta kalınca ya da kilitlenince, elle); oturum açıktır, mesajlar alınır.
 */
/** onay_bekliyor: hesabın başka bir cihazı ya da vakıf müdürü bu girişi onaylamalı (bkz. Bekleme). */
export type Asama = 'denetleniyor' | 'giris' | 'onay_bekliyor' | 'pin_olustur' | 'kilitli' | 'hazir';

/** Yayındaki daha yeni sürüm. `kurulamadi`: bu bilgisayarda kurulumu art arda sonuçsuz kaldı, program eski sürümle çalışıyor. */
export interface YeniSurum {
  surum: string;
  kurulamadi: boolean;
}

export type GuncellemeDurumu =
  | { durum: 'denetleniyor' }
  | { durum: 'indiriliyor'; surum: string; yuzde: number }
  /** Çalışırken arka planda indirildi ve doğrulandı; boşta, çıkışta ya da "Şimdi güncelle" ile kurulur. */
  | { durum: 'hazir'; surum: string }
  | { durum: 'kuruluyor'; surum: string }
  | { durum: 'hata'; mesaj: string };

/** İlk giriş formu: davet kodu varsa `kod`, yoksa başvurulan vakıf `vakif_id`. */
export interface GirisIstegi {
  tc: string;
  ad: string;
  soyad: string;
  unvan: Unvan;
  kod?: string;
  vakif_id?: number;
}

/** Onay bekleyen girişin neyi beklediği; kod yalnızca cihaz onayında vardır (diğer cihazda da görünür). */
export interface Bekleme {
  tur: 'cihaz' | 'mudur' | 'yonetici';
  kod: string | null;
}

/** Duyuruya eklemek için seçilmiş dosya (yolu ana süreç verir; yalnızca seçilen yollar yüklenir). */
export interface SecilenDosya {
  yol: string;
  ad: string;
  boyut: number;
}

export type PinSonucu = { ok: true } | { ok: false; kalan: number; kaldirildi: boolean };

/** Yanlış PIN hakkı: dolunca bu bilgisayardaki kullanıcı kaldırılır. */
export const PIN_HAK = 5;

/** Tahmin edilmesi kolay PIN'leri reddeder; uygunsa null. PIN belirleme ekranı da aynı kuralla anında uyarır. */
export function pinUygunsuz(pin: string): string | null {
  if (!/^\d{4}$/.test(pin)) return 'PIN 4 rakamdan oluşmalı';
  if (/^(\d)\1{3}$/.test(pin)) return 'PIN dört aynı rakam olamaz';
  const r = [...pin].map(Number);
  const artan = r.every((x, i) => i === 0 || x === (r[i - 1]! + 1) % 10);
  const azalan = r.every((x, i) => i === 0 || x === (r[i - 1]! + 9) % 10);
  if (artan || azalan) return 'PIN ardışık rakamlar olamaz (ör. 1234)';
  return null;
}

/**
 * Köprü neden kilitlendi: açılış, boşta kalma, Windows'un kilitlenmesi ya da uyku, kilit düğmesi, başka bilgisayarda
 * PIN girilmesi. Kilit ekranı nedeni yazar.
 */
export type KilitNedeni = 'acilis' | 'bosta' | 'ekran' | 'elle' | 'baska';

/**
 * Kilit ekranının gösterdikleri. Kimin Köprü'sü olduğu (ad, vakıf, fotoğraf) ve bekleyenlerin yalnızca sayısı: kimden
 * geldiği, metni ve hatırlatıcının başlığı PIN'den sonra görünür.
 */
export interface KilitBilgisi {
  /** Oturum yoksa (kimlik okunamadı) null. */
  ben: { ad: string; soyad: string; vakif: string; foto: string | null } | null;
  neden: KilitNedeni;
  /** Boşta kalınca kaç dakikada kilitlenir. */
  bostaDk: number;
  /** Okunmamış mesaj toplamı (bkz. okunmamisToplami), okunmamış duyuru, zamanı gelmiş hatırlatıcı. */
  mesaj: number;
  duyuru: number;
  hatirlatici: number;
  /** Kalan yanlış PIN hakkı (PIN_HAK'tan geriye; programı kapatıp açmak sıfırlamaz). */
  kalanHak: number;
  /** Köprü'nün şu an kullanıldığı başka bilgisayarın adı; bu bilgisayar etkinse null. */
  baska: string | null;
  /** "PIN'imi unuttum" denirse ne olur: girişi onaylayacak bilgisayar, geçmişin geri gelip gelmeyeceği, yetki. */
  kaldirma: KaldirmaBilgisi;
}

/** Listedeki satır: son mesaj ya da ondan sonra bırakılmış ifade ("Siz 👍 bıraktınız: …"). */
export interface SohbetOzeti {
  metin: string;
  /** Son mesajın zamanı. */
  zaman: string;
  /** Satır benim mesajım: başına "Siz:" yazılır. */
  giden: boolean;
}

/**
 * Sohbet kimliği: kişiyle sohbette kişinin kimliği, grup sohbetinde grubun kimliğinin eksilisi
 * (bkz. grupSohbeti). Geçmiş, okunmamış sayıları, özetler ve sohbet pencereleri bununla tutulur.
 */
export interface KisiListesi {
  /** Favoriler ve sohbet edilen kişiler. */
  kisiler: ListeKisi[];
  /** Üyesi olduğum gruplar (vakıf grubu, sonra il grubu önce). */
  gruplar: Grup[];
  /**
   * Üyesi olmadığım ama bu bilgisayarda yazışması duran gruplar (ayrıldım, çıkarıldım ya da sohbet kapandı), son
   * bilinen adlarıyla: yazışma okunur, yazılamaz; kullanıcı silene dek listede kalır.
   */
  eskiGruplar: Grup[];
  /** Yerel geçmişi olan sohbetler, en yeni önce. */
  sohbetler: number[];
  okunmamis: Record<number, number>;
  /** Sohbet başına son mesaj. */
  ozetler: Record<number, SohbetOzeti>;
  /** Geçici "Tüm kullanıcılar" bölümü (boşsa gösterilmez). */
  tumu: number[];
  /** Sessize alınmış sohbetler (bu bilgisayarda): bildirim ve ses yok, okunmamış sayısı yine artar. */
  sessiz: number[];
}

/**
 * Sessize alınmamış sohbetlerdeki okunmamış mesajların toplamı: görev çubuğundaki sayı, tepsi simgesindeki nokta,
 * ana pencerenin başlığı ve kilit ekranı bunu gösterir.
 */
/**
 * Yeniden bağlanınca duyuru listesi en çok bu kadar bekleyip istenir: sunucu yeniden başladığında bütün programlar
 * listeyi aynı anda istemesin.
 */
export const DUYURU_GECIKME_UST = 10_000;

/** Listedeki okunmamış duyuruların kimlikleri. */
export const okunmamisDuyurular = (liste: Duyuru[]): ReadonlySet<number> => new Set(liste.filter((d) => !d.okundu).map((d) => d.id));

/** Duyuru olayını okunmamışlara uygular; değişen bir şey yoksa aynı kümeyi döndürür (pencere boşuna yeniden çizilmesin). */
export function okunmamisUygula(onceki: ReadonlySet<number>, d: DuyuruDegisimi): ReadonlySet<number> {
  const eklenir = d.okunmamis !== undefined && !onceki.has(d.okunmamis);
  const cikar = d.okunan?.some((id) => onceki.has(id)) ?? false;
  if (!eklenir && !cikar) return onceki;
  const yeni = new Set(onceki);
  for (const id of d.okunan ?? []) yeni.delete(id);
  if (d.okunmamis !== undefined) yeni.add(d.okunmamis);
  return yeni;
}

export const okunmamisToplami = (l: Pick<KisiListesi, 'okunmamis' | 'sessiz'>) =>
  Object.entries(l.okunmamis).reduce((t, [id, n]) => (l.sessiz.includes(Number(id)) ? t : t + n), 0);

/**
 * Sohbet penceresindeki "Yeni mesajlar" çizgisinin önüne geldiği mesaj: sondaki `okunmamis` gelen mesajın en eskisi.
 * Okunmamış yoksa null. Geçmişte o kadar gelen mesaj kalmadıysa (silinmişse) bulunabilen en eskisidir.
 */
export function ilkOkunmamis(mesajlar: readonly GecmisKayit[], okunmamis: number): string | null {
  let ilk: string | null = null;
  for (let i = mesajlar.length - 1; i >= 0 && okunmamis > 0; i--) {
    const m = mesajlar[i]!;
    if (m.yon !== 'gelen') continue;
    ilk = m.mesaj_id;
    okunmamis--;
  }
  return ilk;
}

export interface Ben extends Kisi {
  durum: Durum;
  durum_mesaji: string;
  /** Vakıf müdürü: başvuruları onaylar, davet kodu üretir, üyeleri yönetir. */
  mudur: boolean;
  /**
   * Vakıf sorumlusu: müdürü Köprü'de olmayan vakıfta Köprü yönetiminin atadığı personel; vakıf yönetimini müdür gibi
   * kullanır, kendi ünvanıyla görünür. Bu alanı bilmeyen sunucu ve eski kayıtlı profil göndermez.
   */
  vakif_sorumlusu?: boolean;
  /** Herhangi bir yönetici yetkisi var (ayrıntısı `yetki`). */
  yonetici: boolean;
  /**
   * Yürürlükteki yönetici yetkileri: duyuru, üyelik (müdür belirleme, başvurular), il kapsamı; il merkezinin müdürüne
   * müdürlükle gelen il sorumluluğu dahil. Kurucu ve genel yönetici kendinden aşağı yöneticileri atar (bkz. DERECE).
   */
  yetki: Yetki;
  /** Kabul ettiği metin sürümü (bkz. KOSUL_SURUM); bu alanı bilmeyen eski kayıtlı listede yoktur. */
  kosul?: number;
  /** Kişisel veri başvurularıma gelen, henüz görmediğim cevap sayısı (ana ekrandaki şerit). Eski sunucu göndermez. */
  kvkk_yanit?: number;
  /** Yalnızca kurucuda (veri sorumlusu): cevap bekleyen kişisel veri başvurusu sayısı. */
  kvkk_bekleyen?: number;
}

/** Vakfın yetkilisi: müdürü ya da vakıf sorumlusu; vakıf yönetimini açar, vakfına duyuru yazar. */
export const vakifYetkilisi = (b: Pick<Ben, 'mudur' | 'vakif_sorumlusu'> | null | undefined) => !!(b?.mudur || b?.vakif_sorumlusu);

export type Olay =
  | { t: 'asama'; asama: Asama }
  | ({ t: 'guncelleme' } & GuncellemeDurumu)
  /** Yayında daha yeni bir sürüm var. */
  | ({ t: 'yeni_surum' } & YeniSurum)
  /** Hesaba eklenmek isteyen yeni cihazlar (onaylı cihazda gösterilir). */
  | { t: 'cihaz_istekleri'; liste: CihazIstegi[] }
  /** Hesaba başka yerden eklenen, bu bilgisayarda henüz "tanıyorum" denmemiş cihazlar (boşsa uyarı kalkar). */
  | { t: 'yeni_cihazlar'; liste: number[] }
  /** Müdüre: başvuru geldi ya da biri katıldı; yönetim ekranı yenilenir. */
  | { t: 'yonetim' }
  /** Kişisel veri başvurusu geldi ya da cevaplandı; açık başvuru penceresi listesini yeniler. */
  | { t: 'kvkk' }
  /** Tepsiden "Programı kapat" seçildi: ana pencere onay sorar. */
  | { t: 'kapat_sor' }
  /** Kullanıcı çoklu sohbetin penceresini kapatmak istedi; yalnızca o pencereye gider, sohbetten çıkma onayını sorar. */
  | { t: 'sohbet_kapat_sor' }
  /** Yalnızca açık fotoğraf penceresine: başka bir fotoğrafa tıklandı, ona geç. */
  | { t: 'foto_ac'; kisi_id: number; mesaj_id: string }
  | { t: 'ben'; ben: Ben }
  | ({ t: 'kisiler' } & KisiListesi)
  /** Okunmamış mesaj toplamı değişti (bkz. okunmamisToplami). Köprü kilitliyken de gelir: kilit ekranı sayıyı gösterir. */
  | { t: 'okunmamis'; sayi: number }
  | { t: 'mesaj'; kisi_id: number; kayit: GecmisKayit }
  | { t: 'mesaj_durum'; kisi_id: number; mesaj_id: string; durum: MesajDurumu }
  | { t: 'mesaj_ifade'; kisi_id: number; mesaj_id: string; ifadeler: Ifadeler }
  | { t: 'mesaj_duzenle'; kisi_id: number; mesaj_id: string; metin: string; duzenlendi: string }
  /** herkesten: mesajın yerinde "Bu mesaj silindi" kalır (alıntıları da silinir); değilse mesaj bu bilgisayardan kalkar. */
  | { t: 'mesaj_silindi'; kisi_id: number; mesaj_id: string; herkesten: boolean }
  /** yazan: grup sohbetinde yazan üye. */
  | { t: 'yaziyor'; kisi_id: number; yazan?: number }
  | { t: 'mesaj_uyeler'; kisi_id: number; mesaj_id: string; uyeler: UyeDurumlari }
  /** Sohbette gönderilmeyi bekleyen ve yüklenen dosyaların güncel listesi (boşsa hepsi gitti ya da iptal edildi). */
  | { t: 'yuklemeler'; kisi_id: number; liste: Yukleme[] }
  /** Grubun adı ya da üyeleri değişti; açık grup penceresi yeniler. */
  | { t: 'grup'; grup_id: number }
  /** Kişinin Köprü'ye girmiş bilgisayarı kalmadı ya da yeniden oldu (bkz. Api.bilgisayariVar); açık sohbeti şeridi günceller. */
  | { t: 'bilgisayar'; kisi_id: number; var: boolean }
  /** Duyurular değişti; olay okunmamışlara etkisini taşır. Liste yalnızca duyuru paneli açıkken yeniden alınır. */
  | ({ t: 'duyuru' } & DuyuruDegisimi)
  /** Hatırlatıcılar değişti ya da birinin zamanı geldi; liste yeniden alınır. */
  | { t: 'hatirlaticilar' }
  | { t: 'baglanti'; bagli: boolean }
  /** Köprü hesabın bu adlı başka bilgisayarında kullanılıyor (`null`: bu bilgisayarda). Kilit ekranına da gider. */
  | { t: 'etkin'; baska: string | null }
  /**
   * Kilit ekranının gösterdiği sayılardan biri değişti (yeni duyuru, hatırlatıcının zamanı geldi). Sayılar olayın
   * içindedir: kilit ekranı sunucuya sormaz (herkese giden bir duyuruda kilitli bütün programlar aynı anda yüklenmesin).
   */
  | { t: 'kilit'; duyuru: number; hatirlatici: number };

export interface Api {
  asama(): Promise<Asama>;
  surum(): Promise<string>;
  /** Programı tamamen kapatır (tepsideki Çıkış). */
  cikis(): Promise<void>;
  yeniSurum(): Promise<YeniSurum | null>;
  /** Beklemeden denetler, indirir ve kurar (program yeniden açılır); yeni sürüm yoksa 'guncel'. */
  simdiGuncelle(): Promise<'guncel' | 'kuruluyor'>;
  /** Bildirim sesi; değer verilirse değiştirir, açık mı döner. */
  bildirimSesi(acik?: boolean): Promise<boolean>;
  guncellemeDurumu(): Promise<GuncellemeDurumu | null>;
  pinOlustur(pin: string): Promise<void>;
  pinGir(pin: string): Promise<PinSonucu>;
  /** Mevcut PIN doğrulanır (yanlışı hakka sayılır); `yeni` verilirse PIN değişir, verilmezse yalnızca doğrulanır. */
  pinDegistir(eski: string, yeni?: string): Promise<PinSonucu>;
  /** Köprü'yü kilitler: pencereler PIN ister, mesajlar alınmaya devam eder. */
  kilitle(): Promise<void>;
  /** Sunucuya şu an bağlı mı. */
  bagli(): Promise<boolean>;
  giris(istek: GirisIstegi): Promise<{ ok: true } | { ok: false; hata: string }>;
  /** Hesabım var, bu bilgisayarı ekle: yalnızca T.C. ile; giriş öteki bilgisayarımdan onay bekler. */
  bilgisayarEkle(tc: string): Promise<{ ok: true } | { ok: false; hata: string }>;
  /**
   * Bu bilgisayarda oturumu uzun süre açılmadığı için kapanmış bir hesabın mesaj geçmişi ve hatırlatıcıları saklanıyor mu:
   * aynı kişi yeniden giriş yapınca geri gelir. `sil`: saklananları siler (geri alınamaz).
   */
  saklanan(sil?: boolean): Promise<boolean>;
  /** Giriş ekranında başvurulacak vakfı aramak için (oturumsuz). */
  vakifAra(q: string): Promise<VakifSecenegi[]>;
  kaldir(): Promise<void>;
  /** Yürürlükteki Aydınlatma Metni ve Kullanım Koşulları'nın kabulünü sunucuya yazar. */
  kosulKabul(): Promise<void>;
  /** Hesabı sunucudan siler (PIN doğrulanır), ardından bu bilgisayardaki kullanıcıyı kaldırır. */
  hesapSil(pin: string): Promise<PinSonucu>;
  bekleme(): Promise<Bekleme | null>;
  /** Davet kodunu kullanır: kişi o vakfa taşınır (müdür davetiyse müdür olur). */
  kodKullan(kod: string): Promise<void>;
  /** Davet kodu olmadan vakıf ya da ünvan değişikliği başvurusu; vakfın müdürü, müdürlük içinse Köprü yönetimi onaylar. */
  vakifDegistir(vakifId: number, unvan: Unvan): Promise<void>;
  basvurum(): Promise<Basvurum | null>;
  basvurudanVazgec(): Promise<void>;
  /** Kişisel veri başvurularım (KVKK m.13) ve cevapları; liste alınınca cevaplar görülmüş sayılır. */
  kvkkBasvurularim(): Promise<KvkkBasvuru[]>;
  kvkkBasvur(tur: KvkkTur, metin: string): Promise<KvkkBasvuru>;
  /** Yalnızca kurucu (veri sorumlusu): bütün başvurular. Cevap bir kez yazılır. */
  kvkkListe(): Promise<KvkkBasvuruKaydi[]>;
  kvkkCevapla(id: number, cevap: string): Promise<void>;
  /* Aşağıdakiler müdür içindir (kendi vakfı). Köprü yöneticisi `vakifId` vererek herhangi bir vakıf için kullanır. */
  yonetim(vakifId?: number): Promise<YonetimOzeti>;
  basvuruOnayla(id: number, bilgi: BasvuruBilgi, vakifId?: number): Promise<void>;
  basvuruReddet(id: number, vakifId?: number): Promise<void>;
  /** Yeni davet kodu; tamamı yalnızca burada döner. `mudur`: müdür daveti (yalnızca yönetici). */
  davetUret(vakifId?: number, mudur?: boolean): Promise<string>;
  davetIptal(id: number, vakifId?: number): Promise<void>;
  uyeDuzelt(id: number, bilgi: KisiBilgi, vakifId?: number): Promise<void>;
  uyeCikar(id: number, vakifId?: number): Promise<void>;
  /* Aşağıdakiler yalnızca Köprü yöneticisi içindir. */
  /** Vakıf arama; `il` verilirse o ilin bütün vakıfları. */
  yoneticiVakiflar(q: string, il?: string): Promise<YoneticiOzeti>;
  /** Köprü yönetiminin açılışı: kararımı bekleyen başvurular ve yetki alanımdaki illerin özeti. */
  yoneticiOzet(): Promise<KopruYonetimOzeti>;
  /* Kurucu: yöneticiler ve işlem kaydı. Yetki değişikliği PIN ister; `sablon: null` yetkiyi kaldırır. */
  yoneticiler(): Promise<YoneticilerOzeti>;
  yoneticiAyarla(id: number, sablon: YoneticiSablonu | null, iller: string[], pin: string): Promise<PinSonucu>;
  /** Üyeyi müdür yapar ya da müdürlüğünü alır (alırken yeni ünvanı verilir). */
  mudurAyarla(vakifId: number, uyeId: number, mudur: boolean, unvan?: Unvan): Promise<void>;
  /**
   * Vakıf sorumlusu atar (yönetici, müdürü olmayan vakıfta) ya da sorumluluğu kaldırır (yönetici ya da vakfın müdürü).
   * PIN ister. `vakifId`: yönetici olarak seçilen vakıf; müdür kendi vakfı için vermez.
   */
  sorumluAyarla(uyeId: number, sorumlu: boolean, pin: string, vakifId?: number): Promise<PinSonucu>;
  /* Gruplar. Vakıf ve il grubu yönetilmez; serbest grubu yöneticisi yönetir. */
  /** Üyesi değilsem null. */
  grup(grupId: number): Promise<GrupAyrinti | null>;
  /**
   * Üyesi olmadığım ama yazışması bu bilgisayarda duran grup: son bilinen adı; `uyeler` yazışmada mesajı olanlardır
   * (üye listesi artık alınamaz). Böyle bir grup yoksa null.
   */
  eskiGrup(grupId: number): Promise<GrupAyrinti | null>;
  /** coklu: tek seferlik çoklu sohbet (yöneticisiz; penceresini kapatan çıkar). */
  grupOlustur(ad: string, uyeler: number[], coklu?: boolean): Promise<Grup>;
  grupAdDegistir(grupId: number, ad: string): Promise<void>;
  grupUyeEkle(grupId: number, kisiId: number): Promise<void>;
  /** Üyeyi çıkarır; kişi kendisiyse gruptan ayrılır. */
  grupUyeCikar(grupId: number, kisiId: number): Promise<void>;
  /** Çoklu sohbetten çıkar ve sohbetin penceresini kapatır. */
  cokluSohbettenCik(sohbetId: number): Promise<void>;
  /* Duyurular: şifresizdir, sunucuda saklanır. Müdür vakfına, Köprü yöneticisi herkese ya da müdürlere yazar. */
  duyurular(): Promise<Duyuru[]>;
  /**
   * `ek`: yöneticinin seçtiği vakıf ya da ünvanlar, sabitleme, süre, okudum onayı, anket.
   * `dosyalar`: `duyuruDosyaSec` ile seçilmiş yollar; yüklenip duyuruya eklenir.
   */
  duyuruYaz(hedef: DuyuruHedefi, metin: string, ek?: DuyuruEk, dosyalar?: string[]): Promise<void>;
  /** Dosya seçme penceresini açar; seçilenleri döndürür (iptalde boş). */
  duyuruDosyaSec(): Promise<SecilenDosya[]>;
  /** Eki kaydetme penceresiyle indirir. */
  duyuruDosyaKaydet(dosyaId: string, ad: string): Promise<void>;
  /** "Okudum" onayı. */
  duyuruOkudum(id: number): Promise<void>;
  /** Ankette oy verir; boş liste oyu geri alır. */
  duyuruOy(id: number, secenekler: number[]): Promise<void>;
  duyuruSabitle(id: number, sabit: boolean): Promise<void>;
  /** Yazan kişi metni düzeltir; "okudum" onayları sıfırlanır. */
  duyuruDuzenle(id: number, metin: string): Promise<void>;
  /** http(s) bağlantısını varsayılan tarayıcıda açar. */
  baglantiAc(adres: string): Promise<void>;
  duyuruOkuma(id: number): Promise<DuyuruOkuma>;
  /** Bana gelen bütün duyuruları okundu sayar. */
  duyuruOkundu(): Promise<void>;
  duyuruSil(id: number): Promise<void>;
  /** Duyurunun gönderilebileceği iller (vakıfların illeri). */
  duyuruIller(): Promise<string[]>;
  /** Yazmadan önce: duyurunun kaç kişiye gideceği (yazan hariç). */
  duyuruKitle(hedef: DuyuruHedefi, ek?: Pick<DuyuruEk, 'vakif_id' | 'unvanlar' | 'iller'>): Promise<number>;
  /** Süreyi değiştirir: bugünden (zamanlanmış duyuruda yayın gününden) bu kadar gün sonraki günün sonunda kalkar. */
  duyuruBitis(id: number, gun: number): Promise<void>;
  /** Okumayanlara yeniden bildirir; kaç kişiye gittiğini döndürür. */
  duyuruHatirlat(id: number): Promise<number>;
  cihazIstekleri(): Promise<CihazIstegi[]>;
  /**
   * PIN ister; bu bilgisayardaki mesaj geçmişi yeni bilgisayara aktarılır. `tasin`: bu bilgisayar artık kullanılmayacak,
   * yeni bilgisayar geçmişi alınca buradaki oturum kapanır.
   */
  cihazOnayla(id: number, tasin: boolean, pin: string): Promise<PinSonucu>;
  /** Hesabımın onaylı cihazları. */
  cihazlarim(): Promise<Cihazim[]>;
  /** Hesabıma başka yerden eklenen, bu bilgisayarda henüz "tanıyorum" demediğim cihazlar. */
  yeniCihazlar(): Promise<number[]>;
  /** Eklenen cihazları tanıyorum: uyarı kalkar, bu bilgisayardaki mesaj geçmişi onlara da gönderilir. */
  cihazlariTanidim(): Promise<void>;
  /** Başka bir bilgisayarımdaki oturumu kapatır; PIN ister. */
  cihazKapat(id: number, pin: string): Promise<PinSonucu>;
  /** Bu bilgisayardaki mesaj geçmişini başka bir cihazıma aktarır; aktarılan mesaj sayısını döndürür. */
  gecmisAktar(cihazId: number): Promise<number>;
  cihazReddet(id: number): Promise<void>;
  ben(): Promise<Ben | null>;
  kisiler(): Promise<KisiListesi>;
  kisi(id: number): Promise<ListeKisi | null>;
  ara(q: string): Promise<AramaSonucu>;
  vakifPersonel(id: number): Promise<UnvanGrubu[]>;
  favoriEkle(id: number): Promise<void>;
  favoriCikar(id: number): Promise<void>;
  engelle(id: number): Promise<void>;
  engelKaldir(id: number): Promise<void>;
  engellenenler(): Promise<ListeKisi[]>;
  durumAyarla(durum: Durum, mesaj: string): Promise<void>;
  sohbetAc(id: number): Promise<void>;
  /**
   * Kişinin Köprü'ye girmiş bilgisayarı var mı (sunucuya sorulur): sohbet açılınca, yazmadan önce "bilgisayarı yok"
   * şeridi için. Grup sohbetinde ya da sorulamazsa (bağlantı yok, kişi engelledi) null.
   */
  bilgisayariVar(id: number): Promise<boolean | null>;
  gecmis(id: number): Promise<GecmisKayit[]>;
  /** yanitId: yanıtlanan mesaj. */
  mesajGonder(id: number, metin: string, yanitId?: string): Promise<void>;
  /** Mesaja ifade bırakır; boş ifade kaldırır. */
  ifadeBirak(id: number, mesajId: string, ifade: string): Promise<void>;
  /** Kendi metin mesajını düzenler (gönderildikten sonra 15 dakika içinde). */
  mesajDuzenle(id: number, mesajId: string, metin: string): Promise<void>;
  /** Mesajı yalnızca bu bilgisayardan siler (herhangi bir mesaj, her zaman). */
  mesajSil(id: number, mesajId: string): Promise<void>;
  /** Kendi mesajını herkesten siler (gönderildikten sonra 24 saat içinde); dosyanın sunucudaki kopyası da silinir. */
  herkestenSil(id: number, mesajId: string): Promise<void>;
  /** Mesajı başka sohbetlere iletir (en çok ILETME_UST); dosya yeniden yüklenmez. */
  mesajIlet(id: number, mesajId: string, hedefler: number[]): Promise<void>;
  /** Sohbeti sessize alır ya da sesini açar (bu bilgisayarda). */
  sessizeAl(id: number, sessiz: boolean): Promise<void>;
  yenidenGonder(id: number, mesajId: string): Promise<void>;
  /**
   * Eklenen dosyaları sırayla gönderir, ardından (varsa) açıklama yazısını mesaj olarak gönderir. Sıra ana süreçtedir:
   * pencere kapansa da kuyruktakiler gider. İstek, dosyalar sıraya alınınca döner; ilerleme `yuklemeler` olayıyla gelir.
   * Yolları preload çözer: sayfa yol veremez.
   */
  dosyalariGonder(id: number, dosyalar: EklenenDosya[], metin?: string, yanitId?: string): Promise<void>;
  /** Sohbette gönderilmeyi bekleyen ve yüklenen dosyalar. */
  yuklemeler(id: number): Promise<Yukleme[]>;
  /** Sıradaki dosyayı kuyruktan çıkarır, yüklenmekte olanı durdurur, hata vereni listeden kaldırır. */
  yuklemeIptal(id: number, yuklemeId: string): Promise<void>;
  dosyaKaydet(id: number, mesajId: string): Promise<void>;
  /** Fotoğrafı Köprü'nün fotoğraf penceresinde açar (pencere açıksa o fotoğrafa geçer); fotoğraf diske yazılmaz. */
  fotografAc(id: number, mesajId: string): Promise<void>;
  /** Fotoğraf penceresi için: fotoğrafı indirip belleğe çözer (bkz. GORUNTU_TURLERI, GORUNTU_UST). */
  fotografOku(id: number, mesajId: string): Promise<{ veri: Uint8Array; tur: string }>;
  /**
   * Fotoğrafı (bkz. GORUNTU_TURLERI) Windows'un görüntüleyicisinde açar (fotoğraf penceresindeki "Windows'ta aç"): çözülmüş kopyası geçici klasöre yazılır, Köprü
   * kilitlenince ve kapanırken silinir.
   */
  dosyaAc(id: number, mesajId: string): Promise<void>;
  yaziyor(id: number): void;
  /** Arayüz hatasını hata.log'a yazdırır. */
  hataBildir(metin: string): void;
  okundu(id: number): Promise<void>;
  /** Okunmamış mesaj toplamı (bkz. okunmamisToplami); kilit ekranı da sorar. */
  okunmamisSayisi(): Promise<number>;
  /** Kilit ekranının gösterdikleri (kim, neden kilitlendi, bekleyenlerin sayısı, kalan hak). */
  kilitBilgisi(): Promise<KilitBilgisi>;
  /** Profil fotoğrafı (data URL) ya da null. */
  foto(id: number, surum: number): Promise<string | null>;
  /** Dosya seçtirir, küçültür ve yükler. */
  /** Kadrajlanmış kare fotoğraf (JPEG baytları); ana süreç yeniden çözüp küçültür. */
  fotoDegistir(jpeg: Uint8Array): Promise<void>;
  fotoKaldir(): Promise<void>;
  /** Sohbeti siler (onay arayüzde sorulur); silindiyse true. */
  sohbetSil(id: number): Promise<boolean>;
  guvenlikNumarasi(id: number): Promise<string>;
  /* Hatırlatıcılar: yalnızca bu bilgisayarda, şifreli dosyada durur; sunucuya gitmez. */
  /** Hatırlatıcıların penceresini açar (açıksa öne getirir). */
  hatirlaticilariAc(): Promise<void>;
  hatirlaticilar(): Promise<Hatirlatici[]>;
  /**
   * Yeni hatırlatıcı kurar; `id` verilirse onu düzenler (zamanı değişmediyse bekleyen uyarı ve erteleme korunur).
   * Hatırlatıcının kimliğini döndürür.
   */
  hatirlaticiKaydet(girdi: HatirlaticiGirdi, id?: string): Promise<string>;
  hatirlaticiSil(idler: string[]): Promise<void>;
  /**
   * Tek seferliği tamamlar, tekrarlıyı sıradaki zamana ilerletir; `geriAl`: tamamlanmışı yeniden bekleyene çevirir.
   * `zaman`: ekranda görülen kaydın zamanı; kayıt o arada ilerlediyse hiçbir şey yapılmaz (aynı istek iki kez gelse de
   * tek tekrar tamamlanır).
   */
  hatirlaticiTamamla(id: string, zaman: number, geriAl?: boolean): Promise<void>;
  /** Bekleyen uyarıyı `zaman`a (epoch ms) erteler. */
  hatirlaticiErtele(id: string, zaman: number): Promise<void>;
  /** Bu pencerede gönderilmemiş yazı var mı; varken boştaki bilgisayarda güncelleme kurulmaz (bkz. main/taslak.ts). */
  taslakBildir(dolu: boolean): void;
  olay(dinleyici: (o: Olay) => void): () => void;
}

/**
 * `ipcRenderer.invoke` ile çağrılan kanallar: preload bunlardan api'yi kurar, ana süreç aynı adlarla
 * dinler. Api'ye yeni bir istek eklenince buraya da eklenmezse derleme hata verir.
 */
export const KANALLAR = [
  'asama', 'surum', 'cikis', 'yeniSurum', 'simdiGuncelle', 'bildirimSesi', 'guncellemeDurumu',
  'pinOlustur', 'pinGir', 'pinDegistir', 'kilitle', 'bagli', 'kaldir', 'kosulKabul', 'hesapSil', 'ben', 'kisiler', 'kisi', 'ara', 'vakifPersonel', 'favoriEkle',
  'favoriCikar', 'engelle', 'engelKaldir', 'engellenenler', 'durumAyarla', 'sohbetAc', 'bilgisayariVar', 'gecmis', 'mesajGonder',
  'yenidenGonder', 'dosyalariGonder', 'yuklemeler', 'yuklemeIptal', 'dosyaKaydet', 'dosyaAc', 'fotografAc', 'fotografOku', 'okundu', 'okunmamisSayisi', 'kilitBilgisi', 'foto', 'fotoDegistir', 'fotoKaldir', 'sohbetSil',
  'guvenlikNumarasi', 'bekleme', 'cihazIstekleri', 'cihazOnayla', 'cihazReddet', 'cihazlarim', 'yeniCihazlar', 'cihazlariTanidim', 'cihazKapat', 'gecmisAktar', 'ifadeBirak',
  'mesajDuzenle', 'mesajSil', 'herkestenSil', 'mesajIlet', 'sessizeAl', 'vakifAra', 'saklanan', 'kodKullan', 'vakifDegistir', 'basvurum', 'basvurudanVazgec', 'kvkkBasvurularim', 'kvkkBasvur', 'kvkkListe', 'kvkkCevapla', 'yonetim',
  'basvuruOnayla', 'basvuruReddet', 'davetUret', 'davetIptal', 'uyeDuzelt', 'uyeCikar',
  'yoneticiVakiflar', 'yoneticiOzet', 'mudurAyarla', 'sorumluAyarla', 'grup', 'eskiGrup', 'grupOlustur', 'grupAdDegistir', 'grupUyeEkle', 'grupUyeCikar', 'cokluSohbettenCik',
  'duyurular', 'duyuruYaz', 'duyuruOkundu', 'duyuruSil', 'duyuruDosyaSec', 'duyuruDosyaKaydet', 'duyuruOkudum', 'duyuruOy', 'duyuruSabitle', 'duyuruOkuma', 'duyuruDuzenle', 'baglantiAc',
  'duyuruIller', 'duyuruKitle', 'duyuruBitis', 'duyuruHatirlat',
  'yoneticiler', 'yoneticiAyarla',
  'hatirlaticilariAc', 'hatirlaticilar', 'hatirlaticiKaydet', 'hatirlaticiSil', 'hatirlaticiTamamla', 'hatirlaticiErtele',
] as const satisfies readonly (keyof Api)[];

/** Kanal olmayan, preload'da özel kurulan üyeler. */
type OzelUyeler = 'giris' | 'bilgisayarEkle' | 'yaziyor' | 'taslakBildir' | 'hataBildir' | 'olay';
type Eksik = Exclude<keyof Api, (typeof KANALLAR)[number] | OzelUyeler>;
const _KANALLAR_TAM: [Eksik] extends [never] ? true : Eksik = true;

/**
 * Sohbet pencerelerinin çağırabildiği kanallar (en az yetki). Ana süreç bunun dışındakileri yalnızca
 * ana pencereden kabul eder; Sohbet.tsx de yalnızca SohbetApi tipini görür. Kişi listesi her pencereye olay olarak
 * zaten gider; `kisiler` iletme penceresinin ilk listesi, `sohbetAc` iletmeden sonraki şeritte adı tıklanan sohbet içindir.
 * `grupOlustur` kişisel sohbetin "Kişi ekle" düğmesi içindir: karşıdaki kişi ve seçilenlerle çoklu sohbet açar.
 */
export const SOHBET_KANALLARI = [
  'asama', 'kisi', 'kisiler', 'sohbetAc', 'bilgisayariVar', 'gecmis', 'mesajGonder', 'yenidenGonder', 'dosyalariGonder', 'yuklemeler', 'yuklemeIptal', 'dosyaKaydet',
  'fotografAc', 'okundu', 'foto',
  'guvenlikNumarasi', 'favoriEkle', 'favoriCikar', 'engelle', 'engelKaldir', 'ifadeBirak',
  'mesajDuzenle', 'mesajSil', 'herkestenSil', 'mesajIlet', 'sessizeAl', 'ben', 'ara', 'grup', 'eskiGrup', 'grupOlustur', 'grupAdDegistir', 'grupUyeEkle', 'grupUyeCikar', 'cokluSohbettenCik',
  'baglantiAc',
] as const satisfies readonly (typeof KANALLAR)[number][];

/**
 * Köprü kilitliyken (PIN beklenirken) çağrılabilen kanallar: kilit ekranı, güncelleme ve çıkış. `okunmamisSayisi`
 * yalnızca bir sayı verir (kaç mesaj bekliyor); kimden geldiği ve metni kilit açılmadan okunamaz. `kilitBilgisi`
 * kimin Köprü'sü olduğunu (ad, vakıf, fotoğraf), bekleyenlerin yalnızca sayısını ve hesabın öteki bilgisayarlarının adını
 * verir (bkz. KilitBilgisi).
 */
export const KILIT_KANALLARI = [
  'asama', 'surum', 'cikis', 'yeniSurum', 'simdiGuncelle', 'guncellemeDurumu', 'pinGir', 'kaldir', 'okunmamisSayisi',
  'kilitBilgisi',
] as const satisfies readonly (typeof KANALLAR)[number][];

/** Hatırlatıcıların penceresinin çağırabildiği kanallar: yalnızca hatırlatıcılar (kurar, düzenler, tamamlar, erteler, siler). */
export const HATIRLATICI_KANALLARI = [
  'asama', 'hatirlaticilar', 'hatirlaticiKaydet', 'hatirlaticiSil', 'hatirlaticiTamamla', 'hatirlaticiErtele',
] as const satisfies readonly (typeof KANALLAR)[number][];

/** Zamanı gelen hatırlatıcıları gösteren küçük pencerenin çağırabildiği kanallar: listeyi okur, tamamlar, erteler. */
export const HATIRLATMA_KANALLARI = [
  'asama', 'hatirlaticilar', 'hatirlaticiTamamla', 'hatirlaticiErtele',
] as const satisfies readonly (typeof KANALLAR)[number][];

/**
 * Fotoğraf penceresinin çağırabildiği kanallar: sohbetin fotoğraflarını listeler (önceki / sonraki), birini belleğe
 * çözer, kaydeder ya da Windows'ta açar.
 */
export const FOTO_KANALLARI = ['asama', 'gecmis', 'fotografOku', 'dosyaKaydet', 'dosyaAc'] as const satisfies readonly (typeof KANALLAR)[number][];

export type FotoApi = Pick<Api, (typeof FOTO_KANALLARI)[number] | 'hataBildir' | 'olay'>;
export type SohbetApi = Pick<Api, (typeof SOHBET_KANALLARI)[number] | 'yaziyor' | 'taslakBildir' | 'hataBildir' | 'olay'>;
export type HatirlatmaApi = Pick<Api, (typeof HATIRLATMA_KANALLARI)[number] | 'hataBildir' | 'olay'>;
export type HatirlaticiApi = Pick<Api, (typeof HATIRLATICI_KANALLARI)[number] | 'taslakBildir' | 'hataBildir' | 'olay'>;
