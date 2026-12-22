import { existsSync } from 'node:fs';
import { readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { app, safeStorage } from 'electron';
import { atomikYaz, kilitliyseYineDene } from './atomik';
import type { KurulumDenemesi } from './kurulumDenemesi';
import type { PinOzeti } from './pin';

/** Cihaz kimliği: üyelik girişinden sonra bir kez oluşur, "Hesabımı bu bilgisayardan kaldır" ile silinir. */
export interface Kimlik {
  sunucu: string;
  token: string;
  kullanici_id: number;
  cihaz_id: number;
  /** Yerel mesaj geçmişini ve Signal durumunu (signal.bin) şifreleyen anahtar. */
  yerel_anahtar: string;
  /** Açılışta ve çevrimdışından dönüşte sorulan 4 haneli PIN'in özeti; yoksa belirlenmesi istenir. */
  pin?: PinOzeti;
  /** Art arda yanlış PIN sayısı (5'te kullanıcı kaldırılır). */
  pin_hata?: number;
  /** Giriş onay bekliyor: hesabın başka bir cihazından (kod o cihazda da gösterilir) ya da vakıf müdüründen. */
  onay_bekliyor?: boolean;
  /** Yoksa 'cihaz' (bu alan eklenmeden önce yalnızca cihaz onayı vardı). */
  bekleyen?: 'cihaz' | 'mudur' | 'yonetici';
  onay_kodu?: string;
  /** Görülmüş cihaz Signal kimlikleri: kullanıcı → cihaz → kimlik_pub (değişirse uyarı). */
  bilinen: Record<string, Record<string, string>>;
  /** Hesaba başka yerden eklenen, bu bilgisayarda henüz "tanıyorum" denmemiş cihazlar: uyarı kullanıcı kapatana kadar durur. */
  yeni_cihazlar?: number[];
  /** Bu bilgisayarda sessize alınan sohbetler; kullanıcıyla birlikte silinir (başka kullanıcıya geçmez). */
  sessiz?: number[];
  /** "Yeni bilgisayara taşınıyorum" denerek onaylanan cihaz: geçmişi içe alınca bu bilgisayardaki oturumu o kapatır. */
  tasinma?: number;
  /** Sunucuyla bağlantının en son kurulduğu ya da koptuğu an: uzun aradan sonra eksik mesajlar öteki bilgisayardan istenir. */
  son_baglanti?: string;
  /**
   * Köprü şu an hesabın bu adlı başka bilgisayarında kullanılıyor (orada PIN girildi): bu bilgisayar kilitlidir, bildirim
   * ve hatırlatıcı uyarısı göstermez. Yoksa bu bilgisayar etkindir. Saklanır ki açılışta, sunucuya bağlanmadan önce de
   * bilinsin.
   */
  etkin_baska?: string;
}

export interface Ayarlar {
  /** Mesaj bildirimlerinde ses çalınmaz. */
  ses_kapali?: boolean;
  /** Son açılan sürüm: güncellemeden sonra bir kez bildirim gösterilir. */
  son_surum?: string;
  /** Eski sürümlerin hesaba kendiliğinden yazdığı "Dışarıda" bir kez Çevrimiçi'ne çevrildi (bkz. index.ts → durumGocu). */
  durum_gocu?: boolean;
  /** Kullanıcının sohbet penceresine en son verdiği boyut; bütün sohbet pencereleri bununla açılır (pencereBoyutu.ts). */
  sohbet_boyutu?: { genislik: number; yukseklik: number };
  /** Başlatılan son güncelleme kurulumu; sonuçsuz kaldıysa sonraki açılış buradan anlar (kurulumDenemesi.ts). */
  guncelleme_denemesi?: KurulumDenemesi;
}

const kok = () => app.getPath('userData');
const kimlikYolu = () => join(kok(), 'kimlik.bin');
const ayarYolu = () => join(kok(), 'ayarlar.json');
export const gecmisDizini = () => join(kok(), 'gecmis');
export const signalYolu = () => join(kok(), 'signal.bin');
/** Son bilinen profil ve kişi listesi (yerel anahtarla şifreli): sunucuya ulaşılamadan açılışta liste boş kalmasın. */
export const listeYolu = () => join(kok(), 'liste.bin');
/** Bu bilgisayarın hatırlatıcıları (yerel anahtarla şifreli); hesabın öteki bilgisayarlarıyla uçtan uca şifreli eşitlenir. */
export const hatirlaticiYolu = () => join(kok(), 'hatirlaticilar.bin');

/** Windows'ta DPAPI: dosya başka kullanıcı ya da başka bilgisayarda çözülemez. */
export async function kimlikOku(): Promise<Kimlik | null> {
  if (!existsSync(kimlikYolu())) return null;
  try {
    return JSON.parse((await safeStorage.decryptStringAsync(await readFile(kimlikYolu()))).result) as Kimlik;
  } catch {
    return null;
  }
}

/**
 * Chromium şifreleme anahtarını ilk kullanımda üretir ve "Local State" dosyasına birkaç saniye sonra yazar.
 * Giriş ekranı açılırken anahtar önceden üretilir; böylece ilk girişten hemen sonra program çökse de
 * kimlik açılabilir.
 */
export async function anahtariHazirla(): Promise<void> {
  if (await safeStorage.isAsyncEncryptionAvailable()) await safeStorage.encryptStringAsync('hazirlik');
}

/**
 * Kimlik dosyasına dokunan işler sırayla yürür. Kimlik birçok yerden yazılır (PIN, onay, görülen anahtarlar);
 * eşzamanlı iki yazma aynı geçici dosyayı kullanır ve biri ötekinin dosyasını taşıyınca hata verir.
 */
let kimlikSirasi: Promise<unknown> = Promise.resolve();
function kimlikSirayla<T>(f: () => Promise<T>): Promise<T> {
  const p = kimlikSirasi.then(f);
  kimlikSirasi = p.catch(() => {});
  return p;
}

/** Kimlik sırası gelince o anki haliyle yazılır: art arda çağrılarda diskte her zaman en güncel durum kalır. */
export function kimlikYaz(k: Kimlik): Promise<void> {
  return kimlikSirayla(async () => {
    if (!(await safeStorage.isAsyncEncryptionAvailable())) throw new Error('Windows şifreli depolama kullanılamıyor');
    await atomikYaz(kimlikYolu(), await safeStorage.encryptStringAsync(JSON.stringify(k)));
  });
}

/**
 * Kimliği ve Signal durumunu siler (süren bir kimlik yazması varsa bitmesini bekler); yerel anahtarla şifreli veri
 * (mesaj geçmişi, hatırlatıcılar, saklı liste) de silinir. Emanet varsa o veri emanetindir, dokunulmaz.
 */
export function kimlikSil(): Promise<void> {
  return kimlikSirayla(async () => {
    await dosyaSil(kimlikYolu());
    await dosyaSil(signalYolu());
    if (!emanetVar()) await saklananlariSil();
  });
}

const dosyaSil = (yol: string) => kilitliyseYineDene(() => rm(yol, { force: true }));

/** Yerel anahtarla şifreli veri: mesaj geçmişi, hatırlatıcılar ve saklı liste. */
async function saklananlariSil(): Promise<void> {
  await rm(listeYolu(), { force: true });
  await rm(hatirlaticiYolu(), { force: true });
  // Çözülemediği için kenara alınmış eski dosya (bkz. Hatirlaticilar.oku).
  await rm(`${hatirlaticiYolu()}.bozuk`, { force: true });
  await rm(gecmisDizini(), { recursive: true, force: true });
}

/**
 * Emanet: oturumu uzun süre açılmadığı (bkz. shared → CIHAZ_SURESI) ya da Signal durumu kaybolduğu için kapanan
 * hesabın yerel anahtarı. O hesabın mesaj geçmişi, hatırlatıcıları ve saklı listesi diskte şifreli durur; bu dosya
 * olmadan açılamaz. Aynı kişi yeniden giriş yapıp onaylanınca verisi geri açılır; başka biri giriş yaparsa ya da
 * kullanıcı isterse silinir (Cekirdek → emanetiSonuclandir, saklanan). Kimlik gibi Windows'un şifreli deposuyla yazılır.
 */
export interface Emanet {
  kullanici_id: number;
  yerel_anahtar: string;
}
const emanetYolu = () => join(kok(), 'emanet.bin');
export const emanetVar = () => existsSync(emanetYolu());

/**
 * İçeriği çözülemeyen emanet yok sayılır: anahtarı olmayan veri açılamaz, sonuçlanırken silinir. Dosya yalnızca şu an
 * okunamıyorsa (kilitli, erişim yok) hata fırlatılır: yok sayılsaydı sahibinin verisi başkasınınmış gibi silinirdi.
 */
export async function emanetOku(): Promise<Emanet | null> {
  if (!emanetVar()) return null;
  let ham: Buffer;
  try {
    ham = await kilitliyseYineDene(() => readFile(emanetYolu()));
    if (!(await safeStorage.isAsyncEncryptionAvailable())) throw new Error('Windows şifreli depolama kullanılamıyor');
  } catch (e) {
    throw new Error('Bu bilgisayarda saklanan yazışmalar şu an okunamıyor. Birkaç saniye sonra yeniden deneyin.', { cause: e });
  }
  try {
    return JSON.parse((await safeStorage.decryptStringAsync(ham)).result) as Emanet;
  } catch {
    return null;
  }
}

export async function emanetYaz(e: Emanet): Promise<void> {
  if (!(await safeStorage.isAsyncEncryptionAvailable())) throw new Error('Windows şifreli depolama kullanılamıyor');
  await atomikYaz(emanetYolu(), await safeStorage.encryptStringAsync(JSON.stringify(e)));
}

/** Emaneti kapatır; `veriyle`: emanetin verisi de silinir (başkası giriş yaptı ya da kullanıcı istedi). Önce veri, sonra emanet: yarıda kalırsa yeniden denenir. */
export async function emanetSil(veriyle: boolean): Promise<void> {
  if (veriyle) await saklananlariSil();
  await rm(emanetYolu(), { force: true });
}

export async function ayarOku(): Promise<Ayarlar> {
  try {
    return JSON.parse(await readFile(ayarYolu(), 'utf8')) as Ayarlar;
  } catch {
    return {};
  }
}

/**
 * Ayar dosyasında verilen alanları değiştirir. Değişiklikler sırayla okunup yazılır: aynı anda gelen iki değişiklik
 * (açılıştaki iki iş, pencere boyutu) birbirini ezmez ve aynı geçici dosyayı paylaşmaz.
 */
let ayarSirasi: Promise<unknown> = Promise.resolve();
export function ayarGuncelle(degisiklik: Partial<Ayarlar>): Promise<void> {
  const p = ayarSirasi.then(async () => atomikYaz(ayarYolu(), JSON.stringify({ ...(await ayarOku()), ...degisiklik }, null, 2)));
  ayarSirasi = p.catch(() => {});
  return p;
}
