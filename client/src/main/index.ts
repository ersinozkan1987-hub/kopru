import { AsyncLocalStorage } from 'node:async_hooks';
import { createHash, randomUUID } from 'node:crypto';
import { rmSync } from 'node:fs';
import { rm, stat, writeFile } from 'node:fs/promises';
import { basename, join } from 'node:path';
import {
  app,
  BrowserWindow,
  dialog,
  ipcMain,
  Menu,
  nativeImage,
  type NativeImage,
  Notification,
  powerMonitor,
  screen,
  shell,
  Tray,
} from 'electron';
import {
  BasvuruBilgiSema,
  DURUM_ADI,
  DURUMLAR,
  DUYURU_DOSYA_BOYUT,
  DUYURU_DOSYA_UST,
  DuyuruDuzenleSema,
  DuyuruBitisSema,
  DuyuruKitleSema,
  DuyuruOySema,
  DuyuruYazSema,
  KisiBilgiSema,
  KvkkBasvuruSema,
  KvkkCevapSema,
  UNVANLAR,
  UYE_UNVANLARI,
  YoneticiAyarSema,
  FOTO_UST_SINIR,
  type Durum,
  type Unvan,
} from '@sydv/shared';
import {
  DOSYA_ADET_UST,
  FOTO_KANALLARI,
  HATIRLATICI_KANALLARI,
  HATIRLATMA_KANALLARI,
  KANALLAR,
  KILIT_KANALLARI,
  okunmamisToplami,
  SOHBET_KANALLARI,
  YAPISTIRMA_UST,
  type GirisIstegi,
  type GuncellemeDurumu,
  type KisiListesi,
  type Olay,
  type SecilenDosya,
  type YeniSurum,
} from '../ortak';
import { onbellegiTemizle } from './ag';
import { Cekirdek } from './cekirdek';
import { guvenliDosyaAdi, internettenGeldi, SOHBETSIZ, type GonderilecekDosya } from './mesajlasma';
import { noktaEkle, ROZET_BOYU, rozetYazisi, sayiRozeti } from './rozet';
import { ayarGuncelle, ayarOku } from './depo';
import { SOHBET_EN_KUCUK, sohbetPenceresiYeri } from './pencereBoyutu';
import { Guncelleyici } from './guncelleme';
import { ZodError } from 'zod';
import { gunluk, gunlukKur, hataMetni, yutVeKaydet } from './gunluk';
import { dahaYeni, sonucsuz } from './kurulumDenemesi';
import { Taslaklar } from './taslak';

declare const __SUNUCU__: string;

// Geliştirmede aynı bilgisayarda iki ayrı kullanıcıyla denemek için.
if (!app.isPackaged && process.env.SYDV_PROFIL) app.setPath('userData', join(app.getPath('appData'), `sydv-mesaj-${process.env.SYDV_PROFIL}`));
// Uzak Masaüstü ve bazı ekran kartlarında GPU hızlandırması pencereleri beyaz bırakıyor; mesajlaşmaya gerekmez.
app.disableHardwareAcceleration();
if (!app.requestSingleInstanceLock()) app.quit();
// Görev çubuğu kimliği. Windows, görev çubuğundaki düğmenin simgesini bu kimliğe göre tutar. Geliştirme ve test
// çalıştırmaları (paketlenmemiş Electron) ayrı kimlik kullanır: kurulu Köprü'yle aynı kimliği kullandıklarında
// Windows o kimliğin simgesini electron.exe'ninkiyle değiştiriyor, kurulu Köprü'nün düğmesi Electron logosuna
// dönüyordu. Paketlenmiş programın kimliği değişmez (electron-builder.yml → appId ile aynıdır).
app.setAppUserModelId(app.isPackaged ? 'tr.sydv.mesaj' : 'tr.sydv.mesaj.gelistirme');

const cekirdek = new Cekirdek(process.env.SUNUCU_ADRESI ?? __SUNUCU__);
const ikon = () => nativeImage.createFromPath(join(app.getAppPath(), 'build', 'ikon.ico'));
let anaPencere: BrowserWindow | null = null;
const sohbetler = new Map<number, BrowserWindow>();
let tepsi: Tray | null = null;
let cikiliyor = false;
/** Oturum açık (Köprü kilitli de olsa mesajlar alınır): pencere kapatılınca program çalışmayı sürdürür. */
const oturumVar = () => cekirdek.asama === 'hazir' || cekirdek.asama === 'kilitli';

/* ---------- Pencereler ---------- */

/** Sorun giderme kaydı: %APPDATA%\SYDV Mesaj\hata.log (iç ad; mesaj içeriği yazılmaz). */
gunlukKur(join(app.getPath('userData'), 'hata.log'), app.getVersion());
process.on('uncaughtException', (e) => gunluk(`ana süreç: ${e.stack ?? e}`));
process.on('unhandledRejection', (e) => gunluk(`ana süreç (promise): ${e instanceof Error ? e.stack : String(e)}`));

/** Gönderilmemiş yazı duran pencereler: varken boştaki bilgisayarda güncelleme kurulmaz (bkz. taslak.ts). */
const taslaklar = new Taslaklar<Electron.WebContents>();

/** goster: pencere hazır olunca nasıl gösterileceği (uyarı penceresi odağı almadan açılır). */
function pencere(hash: string, secenek: Electron.BrowserWindowConstructorOptions, goster = (w: BrowserWindow) => w.show()) {
  const w = new BrowserWindow({
    ...secenek,
    icon: ikon(),
    show: false,
    autoHideMenuBar: true,
    backgroundColor: '#EEF3F1',
    webPreferences: {
      preload: join(import.meta.dirname, '../preload/index.cjs'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      spellcheck: false,
    },
  });
  const icerik = w.webContents;
  w.on('closed', () => taslaklar.bildir(icerik, false, 0));
  w.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  w.webContents.on('will-navigate', (e) => e.preventDefault());
  w.once('ready-to-show', () => goster(w));
  // Pencere süreci çökerse kaydedilir ve pencere kendiliğinden yeniden yüklenir.
  w.webContents.on('render-process-gone', (_e, d) => {
    gunluk(`pencere ${hash} süreci kapandı: ${d.reason} (${d.exitCode})`);
    taslaklar.bildir(icerik, false, 0);
    if (!w.isDestroyed() && d.reason !== 'clean-exit') setTimeout(() => !w.isDestroyed() && w.reload(), 500);
  });
  w.on('unresponsive', () => gunluk(`pencere ${hash} yanıt vermiyor`));
  w.webContents.on('console-message', (e) => {
    const d = e as unknown as { level?: string | number; message?: string };
    if (d.level === 'error' || d.level === 3) gunluk(`pencere ${hash} konsol: ${String(d.message).slice(0, 2000)}`);
  });
  // Geliştirmede arayüz electron-vite'ın sunucusundan gelir. Paketlenmiş program bu değişkeni dinlemez: dinleseydi
  // bir ortam değişkeniyle arayüzün yerine, programın bütün yetkilerine sahip başka bir sayfa yüklenebilirdi.
  if (!app.isPackaged && process.env.ELECTRON_RENDERER_URL) void w.loadURL(`${process.env.ELECTRON_RENDERER_URL}#${hash}`);
  else void w.loadFile(join(import.meta.dirname, '../renderer/index.html'), { hash });
  return w;
}

function oneGetir(w: BrowserWindow) {
  if (w.isMinimized()) w.restore();
  w.show();
  w.focus();
}

/** kucuk: Windows açılışında başlatıldığında pencere görev çubuğunda küçültülmüş açılır. */
function anaPencereyiGoster(kucuk = false) {
  if (anaPencere) {
    if (!kucuk) oneGetir(anaPencere);
    return;
  }
  anaPencere = pencere('/', { width: 390, height: 720, minWidth: 340, minHeight: 520, title: 'Köprü' });
  if (kucuk) anaPencere.once('ready-to-show', () => anaPencere?.minimize());
  anaPencere.on('close', (e) => {
    // Kapatınca görev çubuğuna küçülür (mesajlar gelmeye devam eder); tamamen çıkış ayarlardan ya da tepsiden.
    if (!cikiliyor && oturumVar()) {
      e.preventDefault();
      anaPencere?.minimize();
    }
  });
  anaPencere.on('query-session-end', windowsKapaniyor);
  anaPencere.on('focus', () => anaPencere && sondur(anaPencere));
  anaPencere.on('closed', () => (anaPencere = null));
  // Başlığı ana süreç yazar (okunmamış sayısıyla: "(3) Köprü"); sayfanın kendi başlığı onu ezmez.
  anaPencere.on('page-title-updated', (e) => e.preventDefault());
  anaPencere.once('ready-to-show', okunmamisGoster);
}

/** Windows kapanıyor ya da kullanıcı Windows oturumunu kapatıyor: pencerelerin kapanması kullanıcının işi değildir. */
function windowsKapaniyor() {
  cikiliyor = true;
}

/** Kullanıcının sohbet penceresine en son verdiği boyut (ayarlar.json: sohbet_boyutu); yoksa dikey varsayılan. */
let sohbetBoyutu: unknown = null;

function sohbetAc(sohbetId: number) {
  const acik = sohbetler.get(sohbetId);
  if (acik) return oneGetir(acik);
  // Pencere, kullanıcının o an baktığı ekranda (fare imlecinin bulunduğu) açılır ve o ekrana sığdırılır.
  const alan = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea;
  const w = pencere(`/sohbet/${sohbetId}`, {
    ...sohbetPenceresiYeri(sohbetBoyutu, alan),
    minWidth: SOHBET_EN_KUCUK.genislik,
    minHeight: SOHBET_EN_KUCUK.yukseklik,
  });
  sohbetler.set(sohbetId, w);
  // Kullanıcı pencereyi boyutlandırınca bu boyut hatırlanır, sonraki sohbet pencereleri de böyle açılır. Ekranı
  // kaplayan (büyütülmüş, tam ekran) boyut hatırlanmaz. Windows bu olayı sürükleme bitince bir kez gönderir.
  w.on('resized', () => {
    if (w.isMaximized() || w.isFullScreen()) return;
    const [genislik, yukseklik] = w.getSize() as [number, number];
    sohbetBoyutu = { genislik, yukseklik };
    void ayarGuncelle({ sohbet_boyutu: { genislik, yukseklik } }).catch(yutVeKaydet('sohbet penceresi boyutu'));
  });
  w.on('focus', () => {
    cekirdek.ondekiSohbet = sohbetId;
    sondur(w);
  });
  w.on('blur', () => {
    if (cekirdek.ondekiSohbet === sohbetId) cekirdek.ondekiSohbet = null;
  });
  // Çoklu sohbetin penceresini kapatan sohbetten çıkar: pencere önce sorar (CokluKapatOnayi), onaylanınca
  // `cokluSohbettenCik` çıkar ve pencereyi kapatır. Program, Köprü oturumu ya da Windows kapanırken sorulmaz, çıkılmaz.
  w.on('query-session-end', windowsKapaniyor);
  w.on('close', (e) => {
    if (cikiliyor || cekirdek.asama !== 'hazir' || !cekirdek.cokluSohbetUyesi(sohbetId)) return;
    e.preventDefault();
    // Küçültülmüş pencere görev çubuğundan da kapatılabilir: soru görünsün.
    oneGetir(w);
    w.webContents.send('olay', { t: 'sohbet_kapat_sor' } satisfies Olay);
  });
  w.on('closed', () => {
    sohbetler.delete(sohbetId);
    if (cekirdek.ondekiSohbet === sohbetId) cekirdek.ondekiSohbet = null;
  });
}

/* ---------- Fotoğraf penceresi ---------- */

let fotoPenceresi: BrowserWindow | null = null;
/**
 * Sohbetteki fotoğrafı Köprü'nün kendi penceresinde açar: büyütülebilen ayrı bir pencere. Fotoğraf pencere sürecinde,
 * bellekte çözülür; diske yazılmaz. Tek pencere vardır: açıkken başka fotoğrafa tıklanırsa o fotoğrafa geçer.
 * Köprü kilitlenince ve hesap kaldırılınca kapatılır (çözülmüş fotoğraf ekranda kalmaz).
 */
function fotografAc(sohbetId: number, mesajId: string) {
  // Kimlik pencerenin adresine girer: yalnızca beklenen biçimdeyse.
  if (!/^[0-9a-f-]{36}$/i.test(mesajId)) throw new Error('Geçersiz mesaj');
  if (fotoPenceresi) {
    fotoPenceresi.webContents.send('olay', { t: 'foto_ac', kisi_id: sohbetId, mesaj_id: mesajId } satisfies Olay);
    return oneGetir(fotoPenceresi);
  }
  // Başlık içerik taşımaz: görev çubuğunda ve pencere listesinde görünür.
  const w = pencere(`/foto/${sohbetId}/${mesajId}`, { width: 980, height: 720, minWidth: 480, minHeight: 360, title: 'Fotoğraf — Köprü' });
  fotoPenceresi = w;
  w.on('page-title-updated', (e) => e.preventDefault());
  w.on('query-session-end', windowsKapaniyor);
  w.on('closed', () => {
    if (fotoPenceresi === w) fotoPenceresi = null;
  });
}

/* ---------- Hatırlatıcılar penceresi ---------- */

let hatirlaticiPenceresi: BrowserWindow | null = null;
/**
 * Hatırlatıcıların kendi penceresi: listeler, liste ve seçilenin ayrıntısı yan yana. Tek pencere vardır; açıksa öne gelir.
 * Sohbet penceresinin ilk boyutunda, imlecin bulunduğu ekranın ortasında açılır. Köprü kilitlenince sohbet pencereleri
 * gibi gizlenir: henüz eklenmemiş hatırlatıcıya yazılanlar durur.
 */
function hatirlaticilariAc() {
  if (hatirlaticiPenceresi) return oneGetir(hatirlaticiPenceresi);
  const alan = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea;
  const w = pencere('/hatirlaticilar', { ...sohbetPenceresiYeri(null, alan), minWidth: 760, minHeight: 480, title: 'Hatırlatıcılar — Köprü' });
  hatirlaticiPenceresi = w;
  w.on('page-title-updated', (e) => e.preventDefault());
  w.on('query-session-end', windowsKapaniyor);
  w.on('closed', () => {
    if (hatirlaticiPenceresi === w) hatirlaticiPenceresi = null;
  });
}

/* ---------- Hatırlatıcı uyarı penceresi ---------- */

let hatirlatmaPenceresi: BrowserWindow | null = null;
/** En son hatırlatıcı bildirimi: yenisi çıkınca ve Köprü kilitlenince kapatılır (bildirim alanında birikmesin, içerik kalmasın). */
let hatirlatmaBildirimi: Notification | null = null;
const HATIRLATMA_EN = 360;
/**
 * Pencere, bekleyen hatırlatıcı sayısına göre boylanır. Ölçüler stil.css'teki `.hatirlatma` ile eşleşir: kenar boşlukları 16,
 * kart başına 104. Dörtten fazlası kaydırılır; beşincinin üstü görünür kalır ki devamı olduğu anlaşılsın.
 */
const hatirlatmaBoyu = (adet: number) => 16 + Math.min(Math.max(adet, 1), 4) * 104 + (adet > 4 ? 44 : 0);

/**
 * Zamanı gelen hatırlatıcıların penceresi: ekranın sağ üstünde (Windows bildirimi sağ altta çıkar), her zaman üstte
 * açılır ve odağı almaz; yazı yazan kullanıcı bölünmez. Kullanıcı kapatırsa hatırlatıcılar bekler; pencere yeni bir
 * uyarıda yeniden açılır. Bekleyen kalmayınca kendiliğinden kapanır (bkz. hatirlatmaGuncelle).
 */
function hatirlatmaGoster() {
  const adet = cekirdek.bekleyenHatirlatici;
  if (cekirdek.asama !== 'hazir' || adet === 0) return;
  if (hatirlatmaPenceresi) {
    hatirlatmaPenceresi.showInactive();
    if (!hatirlatmaPenceresi.isFocused()) hatirlatmaPenceresi.flashFrame(true);
    return;
  }
  const alan = screen.getPrimaryDisplay().workArea;
  const w = pencere(
    '/hatirlatma',
    {
      width: HATIRLATMA_EN,
      height: hatirlatmaBoyu(adet),
      useContentSize: true,
      x: alan.x + alan.width - HATIRLATMA_EN - 24,
      y: alan.y + 16,
      alwaysOnTop: true,
      resizable: false,
      minimizable: false,
      maximizable: false,
      fullscreenable: false,
      // Başlık içerik taşımaz: görev çubuğunda ve pencere listesinde görünür.
      title: 'Hatırlatıcılar',
    },
    (p) => p.showInactive(),
  );
  hatirlatmaPenceresi = w;
  w.on('focus', () => w.flashFrame(false));
  w.on('closed', () => {
    if (hatirlatmaPenceresi === w) hatirlatmaPenceresi = null;
  });
}

/** Hatırlatıcılar değişti: bekleyen kalmadıysa uyarı penceresi kapanır, kaldıysa sayıya göre boylanır. */
function hatirlatmaGuncelle() {
  const w = hatirlatmaPenceresi;
  if (!w || w.isDestroyed()) return;
  const adet = cekirdek.bekleyenHatirlatici;
  if (adet === 0) return w.destroy();
  w.setContentSize(HATIRLATMA_EN, hatirlatmaBoyu(adet));
}

/** Köprü kilitlenince ya da hesap kaldırılınca: pencere ve içerikli bildirim ekranda kalmaz. */
function hatirlatmaKapat() {
  hatirlatmaPenceresi?.destroy();
  hatirlatmaBildirimi?.close();
  hatirlatmaBildirimi = null;
}

/**
 * Gösterilmiş mesaj bildirimleri. Kilit açıkken çıkan bildirim mesajın metnini taşır ve Windows'un bildirim alanında
 * kalır; Köprü kilitlenince hepsi kapatılır ki bilgisayarın başına geçen biri eski mesajları oradan okuyamasın.
 * Bildirim ekrandan kendiliğinden kalkınca ('close' olayı) listeden düşürülmez: o an bildirim alanına geçmiştir,
 * oradan ancak `close()` ile kalkar. Windows bir programın en çok 20 bildirimini saklar; fazlası burada da eskiden
 * başlayarak kapatılır.
 */
const acikBildirimler = new Set<Notification>();
const BILDIRIM_UST = 20;
/**
 * Yeni mesaj bildirimleri, sohbet başına bir tane: aynı sohbetin yeni bildirimi eskisinin yerine geçer (bildirim
 * alanında sohbet başına tek kart kalır), sohbet okununca kapatılır (bkz. okunmamisDegisti).
 */
const sohbetBildirimleri = new Map<number, Notification>();
/** `sohbetId`: yeni mesaj bildirimiyse sohbeti. */
function bildirimGoster(n: Notification, sohbetId?: number) {
  if (sohbetId !== undefined) {
    sohbetBildirimiKapat(sohbetId);
    sohbetBildirimleri.set(sohbetId, n);
  }
  acikBildirimler.add(n);
  for (const eski of acikBildirimler) {
    if (acikBildirimler.size <= BILDIRIM_UST) break;
    acikBildirimler.delete(eski);
    eski.close();
  }
  n.show();
}
function sohbetBildirimiKapat(sohbetId: number) {
  const n = sohbetBildirimleri.get(sohbetId);
  if (!n) return;
  sohbetBildirimleri.delete(sohbetId);
  acikBildirimler.delete(n);
  n.close();
}
function bildirimleriKapat() {
  for (const n of acikBildirimler) n.close();
  acikBildirimler.clear();
  sohbetBildirimleri.clear();
}

function herkese(o: Olay) {
  for (const w of BrowserWindow.getAllWindows()) if (!w.isDestroyed()) w.webContents.send('olay', o);
}

/* ---------- Okunmamış sayısı: görev çubuğu, tepsi, pencere başlığı, kilit ekranı ---------- */

/** Sessize alınmamış sohbetlerdeki okunmamış mesaj toplamı (bkz. okunmamisToplami); oturum yokken sıfır. */
let okunmamis = 0;

const rozetler = new Map<string, NativeImage>();
function rozetResmi(n: number) {
  const yazi = rozetYazisi(n);
  let r = rozetler.get(yazi);
  if (!r) rozetler.set(yazi, (r = nativeImage.createFromBitmap(sayiRozeti(n), { width: ROZET_BOYU, height: ROZET_BOYU })));
  return r;
}

let noktaliTepsi: NativeImage | undefined;
/** Tepsi simgesinin okunmamış mesaj varken gösterilen hali: sağ üstünde kırmızı nokta. */
function noktaliTepsiIkonu() {
  if (noktaliTepsi) return noktaliTepsi;
  const b = ikon().resize({ width: ROZET_BOYU, height: ROZET_BOYU }).toBitmap();
  // Simge beklenen boyda okunamadıysa nokta çizilmez; tepsi düz simgeyle kalır.
  const tam = b.length === ROZET_BOYU * ROZET_BOYU * 4;
  return (noktaliTepsi = tam ? nativeImage.createFromBitmap(noktaEkle(b, ROZET_BOYU), { width: ROZET_BOYU, height: ROZET_BOYU }) : ikon());
}

/**
 * Okunmamış sayısını gösterir: görev çubuğu simgesinde sayı (pencereye dönülüp vurgu söndükten sonra da kalan işaret), ana pencerenin
 * başlığında "(3) Köprü", tepsi simgesinde nokta ve ipucunda sayı. Köprü kilitliyken de gösterilir: sayı içerik taşımaz.
 */
function okunmamisGoster() {
  const w = anaPencere;
  if (w && !w.isDestroyed()) {
    w.setTitle(okunmamis ? `(${okunmamis}) Köprü` : 'Köprü');
    w.setOverlayIcon(okunmamis ? rozetResmi(okunmamis) : null, okunmamis ? `${okunmamis} okunmamış mesaj` : '');
  }
  tepsi?.setImage(okunmamis ? noktaliTepsiIkonu() : ikon());
  tepsiMenusu();
}

function okunmamisAyarla(n: number) {
  if (n === okunmamis) return;
  okunmamis = n;
  okunmamisGoster();
  // Kilitliyken de gider: kilit ekranı kaç mesajın beklediğini yazar.
  herkese({ t: 'okunmamis', sayi: n });
}

/** Kişi listesi yayınlandı: sayı güncellenir; okunan sohbetin bildirimi bildirim alanından kaldırılır. */
function okunmamisDegisti(l: Pick<KisiListesi, 'okunmamis' | 'sessiz'>) {
  okunmamisAyarla(okunmamisToplami(l));
  for (const id of sohbetBildirimleri.keys()) if (!l.okunmamis[id]) sohbetBildirimiKapat(id);
  // Okunan sohbetin penceresi, hiç okunmamış kalmadıysa ana pencere artık dikkat çekmez: mesaj pencereye dönülmeden de
  // okunmuş olabilir (bildirimden açılan sohbette, başka bilgisayarımda).
  for (const [id, w] of sohbetler) if (!l.okunmamis[id] && yananlar.has(w)) sondur(w);
  if (okunmamis === 0 && anaPencere && yananlar.has(anaPencere)) sondur(anaPencere);
}

/**
 * Yeni mesajda görev çubuğu simgesi birkaç kez yanıp söner, sonra yanık kalır (kaç kez yanıp söneceğini ve rengini
 * Windows belirler). Mesaj YENIDEN_YANMA_SN sonra hâlâ okunmadıysa simge bir kez daha yanıp söner; daha fazla
 * yinelenmez. Pencereye dönülünce (pencerelerin `focus` işleyicileri) ya da okunacak mesaj kalmayınca
 * (`okunmamisDegisti`) söner. Geliştirmede süre SYDV_YANMA_SN ile kısaltılır.
 */
const YENIDEN_YANMA_SN = (!app.isPackaged && Number(process.env.SYDV_YANMA_SN)) || 5 * 60;
/** Simgesi yanan pencere → bir kez daha yanıp sönmesinin zamanlayıcısı. */
const yananlar = new WeakMap<BrowserWindow, NodeJS.Timeout>();
function yanipSon(w: BrowserWindow) {
  clearTimeout(yananlar.get(w));
  w.flashFrame(true);
  yananlar.set(
    w,
    setTimeout(() => {
      if (!w.isDestroyed()) w.flashFrame(true);
    }, YENIDEN_YANMA_SN * 1000),
  );
}
function sondur(w: BrowserWindow) {
  clearTimeout(yananlar.get(w));
  yananlar.delete(w);
  if (!w.isDestroyed()) w.flashFrame(false);
}

/* ---------- Tepsi ---------- */

function tepsiMenusu() {
  // Kilitliyken durum değiştirilmez; menüde yalnızca açma ve kapatma kalır.
  const ben = cekirdek.asama === 'hazir' ? cekirdek.ben : null;
  tepsi?.setContextMenu(
    Menu.buildFromTemplate([
      { label: 'Köprü’yü aç', click: () => anaPencereyiGoster() },
      ...(ben
        ? [
            { label: 'Kilitle', click: () => cekirdek.kilitle('elle') },
            { type: 'separator' as const },
            ...DURUMLAR.map((d) => ({
              label: DURUM_ADI[d],
              type: 'radio' as const,
              checked: ben.durum === d,
              click: () => durumDegistir(d),
            })),
          ]
        : []),
      { type: 'separator' },
      {
        label: 'Programı kapat',
        click: () => kapatmayiSor(),
      },
    ]),
  );
  const ipucu = ben ? `Köprü — ${DURUM_ADI[ben.durum]}` : cekirdek.asama === 'kilitli' ? 'Köprü — Kilitli' : 'Köprü';
  tepsi?.setToolTip(okunmamis ? `${ipucu} · ${okunmamis} okunmamış mesaj` : ipucu);
}

/* ---------- Durum ve kilit: 10 dakika boşta kalınca "Dışarıda", 15 dakikada Köprü kilitlenir ---------- */

/**
 * Bilgisayar bu kadar süre hiç kullanılmazsa Köprü kilitlenir (PIN ister). Ölçü Köprü'nün değil bilgisayarın boşta
 * kalmasıdır: başka programda çalışan kullanıcıya PIN sorulmaz. Geliştirmede SYDV_KILIT_SN ile kısaltılır.
 */
const KILIT_BOSTA_SN = (!app.isPackaged && Number(process.env.SYDV_KILIT_SN)) || 15 * 60;

function durumDegistir(d: Durum, mesaj = cekirdek.ben?.durum_mesaji ?? '') {
  cekirdek.durumAyarla(d, mesaj);
}

/**
 * Bu bilgisayar kullanılmıyor mu (10 dakika boşta ya da ekran kilitli). Hesabın seçili durumunu değiştirmez; sunucuya
 * bildirilir ve hesap ancak bağlı bütün bilgisayarları boştaysa "Dışarıda" görünür: boşta duran ikinci bilgisayar,
 * kullanılan bilgisayardaki Çevrimiçi'ni bozmaz.
 */
let bosta = false;
function bostaAyarla(b: boolean) {
  if (b === bosta) return;
  bosta = b;
  cekirdek.bostaBildir(b);
}

setInterval(() => {
  if (!cekirdek.ben) return;
  const bos = powerMonitor.getSystemIdleTime();
  if (bos >= KILIT_BOSTA_SN) cekirdek.kilitle('bosta');
  if (bos >= 600) bostaAyarla(true);
  // Kilitliyken fareyi oynatan başkası olabilir: PIN girilince dönülür (kilitAcildi).
  else if (bos < 60 && cekirdek.asama === 'hazir') bostaAyarla(false);
}, 30_000);
powerMonitor.on('lock-screen', () => {
  bostaAyarla(true);
  cekirdek.kilitle('ekran');
});

/**
 * Eski sürümler boşta kalınca hesabın durumunu "Dışarıda" diye kaydederdi; program o hâlde kapanınca durum öyle kalırdı.
 * Yeni düzende kendiliğinden Dışarıda kaydedilmez: eski kayıt, bu sürümün ilk açılışında bir kez Çevrimiçi'ne çevrilir.
 */
async function durumGocu() {
  const ayar = await ayarOku();
  if (ayar.durum_gocu) return;
  await ayarGuncelle({ durum_gocu: true });
  const ben = cekirdek.ben;
  if (ben?.durum === 'disarida') cekirdek.durumAyarla('cevrimici', ben.durum_mesaji);
}
powerMonitor.on('suspend', () => cekirdek.kilitle('ekran'));

/**
 * Köprü kilitlenince sohbet pencereleri ve hatırlatıcıların penceresi gizlenir (görev çubuğundan da kalkar; küçültülmüş
 * olan oradan açılamasın). Kapatılmazlar: yarım yazılmış mesaj ve hatırlatıcı durur. Değer: pencere gizlenirken
 * küçültülmüş müydü.
 */
const gizlenenler = new Map<BrowserWindow, boolean>();
function pencereleriGizle() {
  for (const w of [...sohbetler.values(), ...(hatirlaticiPenceresi ? [hatirlaticiPenceresi] : [])]) {
    if (w.isDestroyed() || gizlenenler.has(w)) continue;
    gizlenenler.set(w, w.isMinimized());
    w.hide();
  }
}

/** Kilitliyken tıklanan bildirimin sohbeti: PIN girilince açılır. */
let kilitSonrasiSohbet: number | null = null;

function kilitAcildi() {
  for (const [w, kucuk] of gizlenenler) {
    if (w.isDestroyed()) continue;
    w.showInactive();
    if (kucuk) w.minimize();
  }
  gizlenenler.clear();
  bostaAyarla(false);
  durumGocu().catch(yutVeKaydet('durum göçü'));
  if (kilitSonrasiSohbet !== null) sohbetAc(kilitSonrasiSohbet);
  kilitSonrasiSohbet = null;
  // Kilitliyken zamanı gelen hatırlatıcılar yalnızca içeriksiz bildirimle haber verdi; şimdi pencerede görünür.
  hatirlatmaGoster();
}

/* ---------- Çekirdek olayları ---------- */

cekirdek.on('olay', (o) => {
  // Kilitliyken pencerelere içerik gitmez; kilit açılınca pencereler durumu yeniden okur. Kilit ekranı, Köprü'nün
  // kullanıldığı öteki bilgisayarın adını yazar.
  if (o.t === 'asama' || o.t === 'etkin' || cekirdek.asama !== 'kilitli') herkese(o);
  // Kilit ekranı yalnızca sayıları yeniden sorar.
  else if (o.t === 'duyuru' || o.t === 'hatirlaticilar') herkese({ t: 'kilit', duyuru: cekirdek.okunmamisDuyuru, hatirlatici: cekirdek.bekleyenHatirlatici });
  if (o.t === 'ben' || o.t === 'asama') tepsiMenusu();
  if (o.t === 'hatirlaticilar') hatirlatmaGuncelle();
  if (o.t === 'kisiler') okunmamisDegisti(o);
  if (o.t !== 'asama') return;
  // Oturum kapanınca (hesap kaldırıldı) sayı sıfırlanır; kilitlenince ve kilit açılınca olduğu gibi kalır.
  okunmamisAyarla(oturumVar() ? okunmamisToplami(cekirdek.kisiListesi()) : 0);
  if (o.asama !== 'hazir') {
    hatirlatmaKapat();
    bildirimleriKapat();
    // Kilitlenince ve hesap kaldırılınca: çözülmüş fotoğraf ekranda, Windows'ta açılmış fotoğrafların kopyaları diskte kalmaz.
    fotoPenceresi?.destroy();
    if (o.asama !== 'kilitli') hatirlaticiPenceresi?.destroy();
    void acilanlariSil();
  }
  if (o.asama === 'kilitli') pencereleriGizle();
  if (o.asama === 'hazir') kilitAcildi();
  if (o.asama === 'giris') {
    gizlenenler.clear();
    kilitSonrasiSohbet = null;
    for (const w of sohbetler.values()) w.destroy();
    anaPencereyiGoster();
  }
});

/** Bildirim sesi ayarlardan kapatılabilir (ayarlar.json: ses_kapali). */
let sesKapali = false;

cekirdek.on('bildirim', ({ sohbetId, baslik, metin, onemli, listede }) => {
  // Ana pencere öndeyken yeni mesaj listede zaten görünür ("Okunmamış" bölümü): bildirim, ses ve yanıp sönme araya girmez.
  if (listede && cekirdek.asama === 'hazir' && anaPencere?.isFocused()) return;
  // Görev çubuğu simgesi yanıp söner ve pencereye dönülene kadar yanık kalır (Meşgul'de de; sessizdir).
  // Sohbet penceresi açıksa o, değilse ana pencere; kilitliyken sohbet pencereleri gizlidir.
  const hedef = (cekirdek.asama === 'kilitli' ? undefined : sohbetler.get(sohbetId)) ?? anaPencere;
  if (hedef && !hedef.isDestroyed() && !hedef.isFocused()) yanipSon(hedef);
  // "Meşgul" mesaj bildirimlerini susturur; hesabın güvenliğiyle ilgili uyarı (yeni giriş isteği) yine çıkar.
  if (cekirdek.ben?.durum === 'mesgul' && !onemli) return;
  // Kilitliyken metin içeriksiz gelir (Cekirdek.bildir).
  const n = new Notification({ title: baslik, body: metin, icon: ikon(), silent: sesKapali });
  n.on('click', () => {
    if (cekirdek.asama === 'kilitli') {
      // PIN ekranı açılır; sohbet PIN girilince açılır.
      if (sohbetId !== SOHBETSIZ) kilitSonrasiSohbet = sohbetId;
      return anaPencereyiGoster();
    }
    if (sohbetId !== SOHBETSIZ) sohbetAc(sohbetId);
    else anaPencereyiGoster();
  });
  bildirimGoster(n, listede && sohbetId !== SOHBETSIZ ? sohbetId : undefined);
});

/**
 * Zamanı gelen hatırlatıcılar: bildirim ve (kilit açıksa) uyarı penceresi. "Meşgul" durumu bunları susturmaz:
 * hatırlatıcı kullanıcının kendi kurduğu alarmdır. Ses, mesaj bildirimleriyle aynı ayara uyar.
 */
cekirdek.on('hatirlatma', ({ baslik, metin }) => {
  hatirlatmaBildirimi?.close();
  const n = (hatirlatmaBildirimi = new Notification({ title: baslik, body: metin, icon: ikon(), silent: sesKapali }));
  n.on('click', () => {
    // Kilitliyken PIN ekranı açılır; pencere PIN girilince açılır (kilitAcildi).
    if (cekirdek.asama !== 'hazir') return anaPencereyiGoster();
    hatirlatmaGoster();
    hatirlatmaPenceresi?.focus();
  });
  n.show();
  hatirlatmaGoster();
});

/* ---------- Pencere istekleri ---------- */

const SOHBET_IZINLI = new Set<string>(SOHBET_KANALLARI);
const HATIRLATMA_IZINLI = new Set<string>(HATIRLATMA_KANALLARI);
const HATIRLATICI_IZINLI = new Set<string>(HATIRLATICI_KANALLARI);
const FOTO_IZINLI = new Set<string>(FOTO_KANALLARI);
const KILIT_IZINLI = new Set<string>(KILIT_KANALLARI);

/**
 * En az yetki: ana pencere her kanalı; sohbet, fotoğraf, hatırlatıcı ve uyarı pencereleri yalnızca kendi listelerini
 * çağırabilir; tanınmayan gönderen hiçbirini.
 */
function pencereIzinli(gonderen: Electron.WebContents, kanal: string): boolean {
  if (gonderen === anaPencere?.webContents) return true;
  if (gonderen === hatirlatmaPenceresi?.webContents) return HATIRLATMA_IZINLI.has(kanal);
  if (gonderen === hatirlaticiPenceresi?.webContents) return HATIRLATICI_IZINLI.has(kanal);
  if (gonderen === fotoPenceresi?.webContents) return FOTO_IZINLI.has(kanal);
  for (const w of sohbetler.values()) if (!w.isDestroyed() && w.webContents === gonderen) return SOHBET_IZINLI.has(kanal);
  return false;
}

/** Gönderen bu programın pencerelerinden biri mi: yanıt beklemeyen iletiler ('hata', 'yaziyor') için. */
const bizimPencere = (gonderen: Electron.WebContents) =>
  gonderen === anaPencere?.webContents ||
  gonderen === hatirlatmaPenceresi?.webContents ||
  gonderen === hatirlaticiPenceresi?.webContents ||
  gonderen === fotoPenceresi?.webContents ||
  [...sohbetler.values()].some((w) => !w.isDestroyed() && w.webContents === gonderen);

/** İsteği yapan pencere; işleyiciler `istekPenceresi()` ile okur. */
const istekBaglami = new AsyncLocalStorage<BrowserWindow | null>();
const istekPenceresi = () => istekBaglami.getStore() ?? undefined;

/**
 * Dosya seçme ve kaydetme pencereleri isteği yapan pencereye bağlı açılır: Windows o pencereyi, seçim bitene dek
 * kilitler. Bağsız açılınca arkadaki düğmeye yeniden basılabiliyor ve her basışta yeni bir seçme penceresi açılıyordu.
 */
function dosyaAc(o: Electron.OpenDialogOptions) {
  const w = istekPenceresi();
  return w ? dialog.showOpenDialog(w, o) : dialog.showOpenDialog(o);
}
function dosyaKaydetPenceresi(o: Electron.SaveDialogOptions) {
  const w = istekPenceresi();
  return w ? dialog.showSaveDialog(w, o) : dialog.showSaveDialog(o);
}

/** IPC işleyicisi. Hangi pencerenin hangi kanalı çağırabildiği: bkz. pencereIzinli. */
function tut(kanal: (typeof KANALLAR)[number], f: (...a: never[]) => unknown) {
  ipcMain.handle(kanal, async (e, ...a) => {
    try {
      if (!pencereIzinli(e.sender, kanal)) throw new Error('Bu pencereden yapılamaz');
      // Kilitliyken pencereler yalnızca kilit ekranının isteklerini yapabilir.
      if (cekirdek.asama === 'kilitli' && !KILIT_IZINLI.has(kanal)) throw new Error('Köprü kilitli');
      const deger = await istekBaglami.run(BrowserWindow.fromWebContents(e.sender), () => f(...(a as never[])));
      return { ok: true, deger };
    } catch (e) {
      // Şema hatasının iletisi ham JSON'dur; kullanıcıya gösterilmez.
      return { ok: false, hata: e instanceof ZodError ? 'Girilen bilgi geçersiz' : hataMetni(e) };
    }
  });
}

const sayi = (x: unknown) => {
  if (!Number.isInteger(x) || (x as number) <= 0) throw new Error('Geçersiz kimlik');
  return x as number;
};
/** Sohbet kimliği: kişi (pozitif) ya da grup (grubun kimliğinin eksilisi). */
const sohbetNo = (x: unknown) => {
  if (!Number.isInteger(x) || x === 0) throw new Error('Geçersiz sohbet');
  return x as number;
};
/** Kişi kimliğiyle çağrılan işleyiciler: kimliği doğrulayıp asıl işe verir. */
const kisiyle =
  <T>(f: (id: number) => T) =>
  (id: unknown) =>
    f(sayi(id));
const metin = (x: unknown) => {
  if (typeof x !== 'string') throw new Error('Geçersiz metin');
  return x;
};

tut('asama', () => (denetim ? 'denetleniyor' : cekirdek.asama));
tut('surum', () => app.getVersion());
tut('cikis', () => programdanCik());
tut('yeniSurum', () => yeniSurum);
tut('simdiGuncelle', async () => {
  if (!guncelleyici) throw new Error('Geliştirme sürümünde güncelleme yapılmaz');
  if (surumZamanlayici) clearTimeout(surumZamanlayici);
  surumZamanlayici = null;
  return guncelleyici.simdiGuncelle();
});
tut('bildirimSesi', async (acik: unknown) => {
  if (typeof acik === 'boolean') {
    sesKapali = !acik;
    await ayarGuncelle({ ses_kapali: sesKapali });
  }
  return !sesKapali;
});
tut('guncellemeDurumu', () => sonGuncelleme);
tut('pinOlustur', (pin: unknown) => cekirdek.pinOlustur(metin(pin)));
tut('pinGir', (pin: unknown) => cekirdek.pinGir(metin(pin)));
tut('kilitle', () => cekirdek.kilitle('elle'));
tut('bagli', () => cekirdek.bagli);
tut('pinDegistir', (eski: unknown, yeni: unknown) => cekirdek.pinDegistir(metin(eski), yeni === undefined || yeni === null ? undefined : metin(yeni)));
/** İzinli ünvanlardan biri; değilse hata. */
const unvan = (x: unknown, izinli: readonly Unvan[] = UNVANLAR): Unvan => {
  const u = metin(x);
  if (!(izinli as readonly string[]).includes(u)) throw new Error('Ünvan seçin');
  return u as Unvan;
};
/** İlk giriş formu: alanların biçimi burada, anlamı sunucuda denetlenir. */
const girisIstegi = (x: unknown): GirisIstegi => {
  const g = (typeof x === 'object' && x !== null ? x : {}) as Record<string, unknown>;
  return {
    tc: metin(g.tc).trim(),
    ad: metin(g.ad).trim(),
    soyad: metin(g.soyad).trim(),
    unvan: unvan(g.unvan),
    ...(typeof g.kod === 'string' && g.kod.trim() ? { kod: g.kod.trim() } : { vakif_id: sayi(g.vakif_id) }),
  };
};
const kisiBilgi = (x: unknown) => {
  const g = KisiBilgiSema.safeParse(x);
  if (!g.success) throw new Error('Ad, soyad ya da ünvan geçersiz');
  return g.data;
};
ipcMain.handle('giris', async (e, istek: unknown) => {
  try {
    if (e.sender !== anaPencere?.webContents) throw new Error('Yetkisiz istek');
    await cekirdek.katil(girisIstegi(istek));
    return { ok: true };
  } catch (h) {
    return { ok: false, hata: hataMetni(h) };
  }
});
// Giriş gibi yalnızca ana pencereden ve hesap yokken: hesabı olan kişinin bu bilgisayarı yalnızca T.C. ile eklemesi.
ipcMain.handle('bilgisayarEkle', async (e, tc: unknown) => {
  try {
    if (e.sender !== anaPencere?.webContents) throw new Error('Yetkisiz istek');
    await cekirdek.bilgisayarEkle(metin(tc).trim());
    return { ok: true };
  } catch (h) {
    return { ok: false, hata: hataMetni(h) };
  }
});
tut('vakifAra', (q: unknown) => cekirdek.vakifAra(metin(q).slice(0, 100)));
tut('saklanan', (sil: unknown) => cekirdek.saklanan(sil === true));
tut('bekleme', () => cekirdek.bekleme());
tut('kodKullan', (kod: unknown) => cekirdek.kodKullan(metin(kod)));
tut('vakifDegistir', (id: unknown, u: unknown) => cekirdek.sunucu.vakifDegistir(sayi(id), unvan(u)));
tut('basvurum', () => cekirdek.sunucu.basvurum());
tut('basvurudanVazgec', () => cekirdek.sunucu.basvurudanVazgec());
/** Köprü yöneticisinin seçtiği vakıf; müdür kendi vakfı için vermez. */
const vakifNo = (x: unknown) => (x === undefined || x === null ? undefined : sayi(x));
const uyeUnvani = (x: unknown) => unvan(x, UYE_UNVANLARI);
tut('yonetim', (v: unknown) => cekirdek.sunucu.yonetim(vakifNo(v)));
tut('basvuruOnayla', (id: unknown, bilgi: unknown, v: unknown) => {
  const g = BasvuruBilgiSema.safeParse(bilgi);
  if (!g.success) throw new Error('Ad, soyad ya da ünvan geçersiz');
  return cekirdek.sunucu.basvuruOnayla(sayi(id), g.data, vakifNo(v));
});
tut('basvuruReddet', (id: unknown, v: unknown) => cekirdek.sunucu.basvuruReddet(sayi(id), vakifNo(v)));
tut('davetUret', (v: unknown, mudur: unknown) => cekirdek.sunucu.davetUret(vakifNo(v), mudur === true));
tut('davetIptal', (id: unknown, v: unknown) => cekirdek.sunucu.davetIptal(sayi(id), vakifNo(v)));
tut('uyeDuzelt', (id: unknown, bilgi: unknown, v: unknown) => cekirdek.sunucu.uyeDuzelt(sayi(id), kisiBilgi(bilgi), vakifNo(v)));
tut('uyeCikar', (id: unknown, v: unknown) => cekirdek.sunucu.uyeCikar(sayi(id), vakifNo(v)));
tut('yoneticiVakiflar', (q: unknown, il: unknown) =>
  cekirdek.sunucu.yoneticiVakiflar(metin(q).slice(0, 100), il === undefined || il === null ? undefined : metin(il).slice(0, 40)),
);
tut('yoneticiOzet', () => cekirdek.sunucu.yoneticiOzet());
tut('mudurAyarla', (v: unknown, uye: unknown, mudur: unknown, unvan: unknown) =>
  cekirdek.sunucu.mudurAyarla(sayi(v), sayi(uye), mudur === true, mudur === true ? undefined : uyeUnvani(unvan)),
);
tut('sorumluAyarla', (uye: unknown, sorumlu: unknown, pin: unknown, v: unknown) =>
  cekirdek.sorumluAyarla(sayi(uye), sorumlu === true, metin(pin), vakifNo(v)),
);
// Onay arayüzde sorulur (KaldirOnayi).
tut('kaldir', () => cekirdek.kaldir());
tut('kosulKabul', () => cekirdek.kosulKabul());
tut('kvkkBasvurularim', () => cekirdek.kvkkBasvurularim());
tut('kvkkBasvur', (tur: unknown, m: unknown) => {
  const g = KvkkBasvuruSema.parse({ tur, metin: m });
  return cekirdek.sunucu.kvkkBasvur(g.tur, g.metin);
});
tut('kvkkListe', () => cekirdek.sunucu.kvkkListe());
tut('kvkkCevapla', (id: unknown, cevap: unknown) => cekirdek.kvkkCevapla(sayi(id), KvkkCevapSema.parse({ cevap }).cevap));
tut('hesapSil', (pin: unknown) => cekirdek.hesapSil(metin(pin)));
tut('cihazIstekleri', () => cekirdek.sunucu.cihazIstekleri());
tut('cihazOnayla', (id: unknown, tasin: unknown, pin: unknown) => cekirdek.cihazOnayla(sayi(id), tasin === true, metin(pin)));
tut('cihazlarim', () => cekirdek.sunucu.cihazlarim());
tut('yeniCihazlar', () => cekirdek.mesaj.anahtarlar.yeniCihazlar());
tut('cihazlariTanidim', () => cekirdek.cihazlariTanidim());
tut('cihazKapat', (id: unknown, pin: unknown) => cekirdek.cihazKapat(sayi(id), metin(pin)));
tut('gecmisAktar', kisiyle((id) => cekirdek.gecmisAktar(id)));
tut('cihazReddet', kisiyle((id) => cekirdek.cihazReddet(id)));
tut('ben', () => cekirdek.ben);
tut('kisiler', () => cekirdek.kisiListesi());
tut('kisi', kisiyle((id) => cekirdek.kisiGetir(id)));
tut('ara', (q: unknown) => cekirdek.sunucu.ara(metin(q)));
tut('vakifPersonel', kisiyle((id) => cekirdek.sunucu.vakifPersonel(id)));
tut('favoriEkle', kisiyle((id) => cekirdek.favoriEkle(id)));
tut('favoriCikar', kisiyle((id) => cekirdek.favoriCikar(id)));
tut('engelle', kisiyle((id) => cekirdek.engelle(id)));
tut('engelKaldir', kisiyle((id) => cekirdek.engelKaldir(id)));
tut('engellenenler', () => cekirdek.sunucu.engellenenler());
tut('durumAyarla', (d: unknown, m: unknown) => {
  if (!DURUMLAR.includes(d as Durum)) throw new Error('Geçersiz durum');
  durumDegistir(d as Durum, metin(m).slice(0, 140));
});
tut('sohbetAc', (id: unknown) => {
  // Kişi kendisiyle sohbet açamaz.
  if (sohbetNo(id) !== cekirdek.ben?.id) sohbetAc(sohbetNo(id));
});
tut('gecmis', (id: unknown) => cekirdek.mesaj.gecmis(sohbetNo(id)));
tut('bilgisayariVar', (id: unknown) => cekirdek.mesaj.bilgisayariVar(sohbetNo(id)));
tut('mesajGonder', (id: unknown, m: unknown, yanit: unknown) =>
  cekirdek.mesaj.mesajGonder(sohbetNo(id), metin(m), yanit === undefined || yanit === null ? undefined : metin(yanit)),
);
tut('mesajDuzenle', (id: unknown, m: unknown, yeni: unknown) => cekirdek.mesaj.mesajDuzenle(sohbetNo(id), metin(m), metin(yeni)));
tut('ifadeBirak', (id: unknown, m: unknown, ifade: unknown) => cekirdek.mesaj.ifadeBirak(sohbetNo(id), metin(m), metin(ifade).slice(0, 16)));
// Onay arayüzde sorulur.
tut('mesajSil', (id: unknown, m: unknown) => cekirdek.mesaj.mesajSil(sohbetNo(id), metin(m)));
tut('herkestenSil', (id: unknown, m: unknown) => cekirdek.mesaj.herkestenSil(sohbetNo(id), metin(m)));
tut('mesajIlet', (id: unknown, m: unknown, hedefler: unknown) => {
  if (!Array.isArray(hedefler)) throw new Error('Geçersiz sohbet listesi');
  return cekirdek.mesaj.mesajIlet(sohbetNo(id), metin(m), hedefler.map(sohbetNo));
});
tut('sessizeAl', (id: unknown, sessiz: unknown) => cekirdek.sessizeAl(sohbetNo(id), sessiz === true));
tut('yenidenGonder', (id: unknown, m: unknown) => cekirdek.mesaj.yenidenGonder(sohbetNo(id), metin(m)));
/**
 * Pencereden gelen dosyayı gönderilecek hale getirir. Yol, preload'da gerçek bir dosyadan çözülmüştür. Yolu olmayan
 * içerik (panodan yapıştırılan ekran görüntüsü) baytlarıyla gelir ve geçici bir dosyaya yazılır; gönderim bitince
 * (gitse de gitmese de) o dosya silinir.
 */
async function gonderilecekDosya(x: unknown): Promise<GonderilecekDosya> {
  const d = (typeof x === 'object' && x !== null ? x : {}) as Record<string, unknown>;
  const id = metin(d.id);
  if (!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(id)) throw new Error('Geçersiz dosya');
  const onizleme = typeof d.onizleme === 'string' ? d.onizleme : undefined;
  if (typeof d.yol === 'string' && d.yol) {
    const bilgi = await stat(d.yol);
    if (!bilgi.isFile()) throw new Error('Klasör gönderilemez; dosya seçin');
    return { id, yol: d.yol, ad: basename(d.yol), boyut: bilgi.size, onizleme };
  }
  if (!(d.veri instanceof Uint8Array) || d.veri.length === 0 || d.veri.length > YAPISTIRMA_UST)
    throw new Error(`Yapıştırılan içerik gönderilemedi (en çok ${YAPISTIRMA_UST / 1024 / 1024} MB)`);
  const yol = join(app.getPath('temp'), `sydv-${randomUUID()}`);
  await writeFile(yol, d.veri);
  return { id, yol, ad: guvenliDosyaAdi(metin(d.ad)), boyut: d.veri.length, onizleme, temizle: () => rm(yol, { force: true }) };
}

tut('dosyalariGonder', async (id: unknown, dosyalar: unknown, m: unknown, yanit: unknown) => {
  const sohbetId = sohbetNo(id);
  if (!Array.isArray(dosyalar) || dosyalar.length === 0 || dosyalar.length > DOSYA_ADET_UST)
    throw new Error(`Bir seferde en çok ${DOSYA_ADET_UST} dosya gönderilebilir`);
  const liste: GonderilecekDosya[] = [];
  try {
    for (const d of dosyalar) liste.push(await gonderilecekDosya(d));
  } catch (e) {
    // Biri geçersizse hiçbiri gönderilmez; o ana dek yazılmış geçici dosyalar silinir.
    await Promise.all(liste.flatMap((d) => (d.temizle ? [d.temizle().catch(yutVeKaydet('geçici dosya temizliği'))] : [])));
    throw e;
  }
  // Beklenmez: dosyalar sıraya alınınca istek döner, ilerleme `yuklemeler` olayıyla pencereye gider.
  void cekirdek.mesaj.topluGonder(sohbetId, liste, typeof m === 'string' && m.trim() ? m : undefined, typeof yanit === 'string' ? yanit : undefined);
});
tut('yuklemeler', (id: unknown) => cekirdek.mesaj.yuklemeListesi(sohbetNo(id)));
tut('yuklemeIptal', (id: unknown, yuklemeId: unknown) => cekirdek.mesaj.yuklemeIptal(sohbetNo(id), metin(yuklemeId)));
/**
 * Windows'un görüntüleyicisinde açılan fotoğrafların çözülmüş kopyaları. Köprü'nün şifreli geçmişinin dışında, açık
 * dosyalardır; bu yüzden gezici olmayan geçici klasörde (profil başına ayrı) durur ve Köprü kilitlenince, hesap
 * kaldırılınca, kapanırken ve açılışta silinir. Görüntüleyicinin o an açık tuttuğu dosya silinemez: sonraki temizlikte
 * yeniden denenir. Windows'un kendi izleri (küçük resim önbelleği, son kullanılanlar) Köprü'nün elinde değildir.
 */
const acilanDizini = () => join(app.getPath('temp'), `kopru-acilan-${createHash('sha256').update(app.getPath('userData')).digest('hex').slice(0, 12)}`);
const acilanlariSil = () => rm(acilanDizini(), { recursive: true, force: true, maxRetries: 2 }).catch(yutVeKaydet('açılan fotoğrafların silinmesi'));
tut('fotografAc', (id: unknown, mesajId: unknown) => fotografAc(sohbetNo(id), metin(mesajId)));
tut('fotografOku', (id: unknown, mesajId: unknown) => cekirdek.mesaj.fotografOku(sohbetNo(id), metin(mesajId)));
tut('dosyaAc', async (id: unknown, mesajId: unknown) => {
  const yol = await cekirdek.mesaj.fotografCoz(sohbetNo(id), metin(mesajId), acilanDizini());
  await internettenGeldi(yol);
  const hata = await shell.openPath(yol);
  if (hata) throw new Error(`Fotoğraf açılamadı: ${hata}`);
});
tut('dosyaKaydet', async (id: unknown, mesajId: unknown) => {
  const sohbetId = sohbetNo(id);
  const mesaj = metin(mesajId);
  const ad = await cekirdek.mesaj.dosyaAdi(sohbetId, mesaj);
  const s = await dosyaKaydetPenceresi({ title: 'Dosyayı kaydet', defaultPath: join(app.getPath('downloads'), ad) });
  if (s.canceled || !s.filePath) return;
  await cekirdek.mesaj.dosyaKaydet(sohbetId, mesaj, s.filePath);
  await internettenGeldi(s.filePath);
  shell.showItemInFolder(s.filePath);
});
ipcMain.on('hata', (e, metin: unknown) => {
  // Devam satırları girintilenir: hata yığını okunur kalır, araya kayıt gibi görünen sahte satır sokulamaz.
  if (bizimPencere(e.sender)) gunluk(`arayüz: ${String(metin).slice(0, 4000).replace(/\r?\n/g, '\n    ')}`);
});
ipcMain.on('yaziyor', (e, id: unknown) => {
  if (bizimPencere(e.sender) && Number.isInteger(id) && cekirdek.asama === 'hazir') cekirdek.yaziyor(id as number);
});
ipcMain.on('taslak', (e, dolu: unknown) => {
  if (bizimPencere(e.sender)) taslaklar.bildir(e.sender, dolu === true, Date.now());
});
tut('okundu', (id: unknown) => cekirdek.mesaj.okundu(sohbetNo(id)));
tut('okunmamisSayisi', () => okunmamis);
tut('kilitBilgisi', () => cekirdek.kilitBilgisi(Math.max(1, Math.round(KILIT_BOSTA_SN / 60))));
tut('foto', (id: unknown, surum: unknown) => cekirdek.foto(sayi(id), Number(surum) || 0));
// Fotoğraf sayfada kadrajlanır (kırpma, döndürme); gelen baytlar burada yeniden çözülüp küçültülür: sayfaya güvenilmez.
tut('fotoDegistir', async (veri: unknown) => {
  if (!(veri instanceof Uint8Array) || veri.length === 0 || veri.length > 5 * 1024 * 1024) throw new Error('Geçersiz fotoğraf');
  await cekirdek.sunucu.fotoYukle(profilFotografi(nativeImage.createFromBuffer(Buffer.from(veri))));
});
tut('fotoKaldir', () => cekirdek.sunucu.fotoKaldir());
// Onay arayüzde sorulur.
tut('sohbetSil', async (id: unknown) => {
  sohbetler.get(sohbetNo(id))?.destroy();
  await cekirdek.mesaj.sohbetSil(sohbetNo(id));
  return true;
});
tut('yoneticiler', () => cekirdek.sunucu.yoneticiler());
tut('yoneticiAyarla', (id: unknown, sablon: unknown, iller: unknown, pin: unknown) => {
  const g = YoneticiAyarSema.parse({ sablon, iller });
  return cekirdek.yoneticiAyarla(sayi(id), g.sablon, g.iller ?? [], metin(pin));
});
tut('duyurular', () => cekirdek.duyurular());
// Duyuruya eklenecek dosyalar: yalnızca seçme penceresinden gelen yollar yüklenir (arayüz keyfi bir yol veremez).
const secilenDuyuruDosyalari = new Set<string>();
tut('duyuruDosyaSec', async (): Promise<SecilenDosya[]> => {
  const s = await dosyaAc({ title: 'Duyuruya eklenecek dosyalar', properties: ['openFile', 'multiSelections'] });
  if (s.canceled) return [];
  const secilen: SecilenDosya[] = [];
  for (const yol of s.filePaths.slice(0, DUYURU_DOSYA_UST)) {
    const { size } = await stat(yol);
    if (size > DUYURU_DOSYA_BOYUT) throw new Error(`${basename(yol)}: ek dosyalar en çok ${DUYURU_DOSYA_BOYUT / 1024 / 1024} MB olabilir`);
    secilenDuyuruDosyalari.add(yol);
    secilen.push({ yol, ad: basename(yol), boyut: size });
  }
  return secilen;
});
tut('duyuruYaz', (hedef: unknown, m: unknown, ek: unknown, dosyalar: unknown) => {
  const g = DuyuruYazSema.omit({ dosyalar: true }).parse({ ...(ek && typeof ek === 'object' ? ek : {}), hedef, metin: metin(m) });
  const yollar = dosyalar === undefined ? [] : (dosyalar as unknown[]).map(metin);
  if (yollar.length > DUYURU_DOSYA_UST || !yollar.every((y) => secilenDuyuruDosyalari.has(y))) throw new Error('Geçersiz ek dosya');
  const { hedef: h, metin: mt, ...kalan } = g;
  return cekirdek.sunucu.duyuruYaz(h, mt, kalan, yollar);
});
tut('duyuruDosyaKaydet', async (dosyaId: unknown, ad: unknown) => {
  const id = metin(dosyaId);
  if (!/^[0-9a-f-]{36}$/.test(id)) throw new Error('Geçersiz dosya');
  const s = await dosyaKaydetPenceresi({ title: 'Eki kaydet', defaultPath: join(app.getPath('downloads'), guvenliDosyaAdi(metin(ad))) });
  if (s.canceled || !s.filePath) return;
  await cekirdek.sunucu.duyuruDosyaIndir(id, s.filePath);
  await internettenGeldi(s.filePath);
  shell.showItemInFolder(s.filePath);
});
tut('duyuruOkudum', kisiyle((id) => cekirdek.sunucu.duyuruOkudum(id)));
tut('duyuruOy', (id: unknown, secenekler: unknown) => cekirdek.sunucu.duyuruOy(sayi(id), DuyuruOySema.parse({ secenekler }).secenekler));
tut('duyuruSabitle', (id: unknown, sabit: unknown) => cekirdek.sunucu.duyuruSabitle(sayi(id), sabit === true));
tut('duyuruDuzenle', (id: unknown, m: unknown) => cekirdek.sunucu.duyuruDuzenle(sayi(id), DuyuruDuzenleSema.parse({ metin: metin(m) }).metin));
// Duyurudaki ve mesajdaki bağlantı varsayılan tarayıcıda açılır; yalnızca http(s).
tut('baglantiAc', async (adres: unknown) => {
  const u = new URL(metin(adres));
  if (u.protocol !== 'https:' && u.protocol !== 'http:') throw new Error('Geçersiz bağlantı');
  await shell.openExternal(u.href);
});
tut('duyuruOkuma', kisiyle((id) => cekirdek.sunucu.duyuruOkuma(id)));
tut('duyuruOkundu', () => cekirdek.sunucu.duyuruOkundu());
tut('duyuruSil', kisiyle((id) => cekirdek.sunucu.duyuruSil(id)));
tut('duyuruIller', () => cekirdek.sunucu.duyuruIller());
tut('duyuruKitle', (hedef: unknown, ek: unknown) => {
  const { hedef: h, ...kalan } = DuyuruKitleSema.parse({ ...(ek && typeof ek === 'object' ? ek : {}), hedef });
  return cekirdek.sunucu.duyuruKitle(h, kalan);
});
tut('duyuruBitis', (id: unknown, gun: unknown) => cekirdek.sunucu.duyuruBitis(sayi(id), DuyuruBitisSema.parse({ gun }).gun));
tut('duyuruHatirlat', kisiyle((id) => cekirdek.sunucu.duyuruHatirlat(id)));
tut('grup', kisiyle((id) => cekirdek.sunucu.grup(id)));
tut('eskiGrup', kisiyle((id) => cekirdek.eskiGrup(id)));
tut('grupOlustur', (ad: unknown, uyeler: unknown, coklu: unknown) => {
  if (!Array.isArray(uyeler)) throw new Error('Geçersiz üye listesi');
  return cekirdek.sunucu.grupOlustur(metin(ad), uyeler.map(sayi), coklu === true);
});
tut('grupAdDegistir', (id: unknown, ad: unknown) => cekirdek.sunucu.grupAdDegistir(sayi(id), metin(ad)));
tut('grupUyeEkle', (id: unknown, kisi: unknown) => cekirdek.sunucu.grupUyeEkle(sayi(id), sayi(kisi)));
tut('grupUyeCikar', (id: unknown, kisi: unknown) => cekirdek.sunucu.grupUyeCikar(sayi(id), sayi(kisi)));
// Çıkılamazsa (bağlantı yok) pencere açık kalır ve nedenini gösterir.
tut('cokluSohbettenCik', async (id: unknown) => {
  const sohbetId = sohbetNo(id);
  await cekirdek.cokluSohbettenCik(sohbetId);
  sohbetler.get(sohbetId)?.destroy();
});
tut('guvenlikNumarasi', (id: unknown) => cekirdek.mesaj.guvenlikNumarasi(sayi(id)));
// Hatırlatıcılar: isteğin biçimini servis denetler (bkz. hatirlatici.ts).
tut('hatirlaticilariAc', () => hatirlaticilariAc());
tut('hatirlaticilar', () => cekirdek.hatirlatici.hepsi());
tut('hatirlaticiKaydet', (girdi: unknown, id: unknown) => cekirdek.hatirlatici.kaydet(girdi, id ?? undefined));
tut('hatirlaticiSil', (idler: unknown) => cekirdek.hatirlatici.sil(idler));
tut('hatirlaticiTamamla', (id: unknown, zaman: unknown, geriAl: unknown) => cekirdek.hatirlatici.tamamla(id, zaman, geriAl));
tut('hatirlaticiErtele', (id: unknown, zaman: unknown) => cekirdek.hatirlatici.ertele(id, zaman));


/** Ortadan kare kırpar, 256×256'ya küçültür, JPEG yapar (sunucu sınırı 300 KB). */
function profilFotografi(r: NativeImage): Buffer {
  if (r.isEmpty()) throw new Error('Resim açılamadı; JPEG ya da PNG deneyin');
  const { width: g, height: y } = r.getSize();
  const k = Math.min(g, y);
  const kare = r.crop({ x: Math.floor((g - k) / 2), y: Math.floor((y - k) / 2), width: k, height: k });
  const kucuk = kare.resize({ width: 256, height: 256, quality: 'best' });
  for (const kalite of [85, 70, 50]) {
    const jpeg = kucuk.toJPEG(kalite);
    if (jpeg.length <= FOTO_UST_SINIR) return jpeg;
  }
  throw new Error('Fotoğraf küçültülemedi');
}

/* ---------- Yaşam döngüsü ---------- */

app.on('second-instance', () => anaPencereyiGoster());
app.on('before-quit', () => (cikiliyor = true));
// Kapanırken açılan fotoğrafların kopyaları silinir; süreç bitmeden tamamlansın diye eşzamanlı. Silinemeyen (açık duran)
// dosya bir sonraki açılışta silinir.
app.on('will-quit', () => {
  try {
    rmSync(acilanDizini(), { recursive: true, force: true });
  } catch (e) {
    yutVeKaydet('açılan fotoğrafların silinmesi')(e);
  }
});
app.on('window-all-closed', () => {
  if (!oturumVar()) app.quit();
});

/** Tepsideki "Çıkış" ve ayarlardaki "Programdan çık"; indirilmiş güncelleme varsa çıkışta kurulur. */
/**
 * Tepsideki "Programı kapat". Kilit açıkken onay ana pencerede sorulur (KapatOnayi): kapalıyken
 * mesaj bildirimi gelmez. Giriş ya da PIN ekranındayken doğrudan kapanır.
 */
function kapatmayiSor() {
  if (cekirdek.asama !== 'hazir') return programdanCik();
  anaPencereyiGoster();
  anaPencere?.webContents.send('olay', { t: 'kapat_sor' } satisfies Olay);
}

/** Onaylanmış çıkış. İndirilmiş güncelleme varsa çıkışta kurulur (bu bilgisayarda kurulamıyorsa kurulmaz). */
function programdanCik() {
  cikiliyor = true;
  void (async () => {
    if (!(await guncelleyici?.kur())) app.quit();
  })();
}

/* ---------- Otomatik güncelleme ---------- */

let guncelleyici: Guncelleyici | null = null;
/** Açılış denetimi sürerken pencere "denetleniyor" ekranını gösterir. */
let denetim = app.isPackaged;
let sonGuncelleme: GuncellemeDurumu | null = null;

/**
 * Sunucu yeni sürümü bildirince 0–30 dakika rastgele beklenip indirilir; 10.000 programın aynı anda
 * indirmesi önlenir. Kurulum, bilgisayar boştayken ya da çıkışta yapılır.
 */
let surumZamanlayici: NodeJS.Timeout | null = null;
/** Bilinen yeni sürüm: ana pencerede "Şimdi güncelle" (kurulamıyorsa "Yeniden dene") şeridi gösterilir. */
let yeniSurum: YeniSurum | null = null;
function yeniSurumBildir(surum: string) {
  const kurulamadi = !!guncelleyici?.kurulamiyor;
  if (yeniSurum?.surum === surum && yeniSurum.kurulamadi === kurulamadi) return;
  yeniSurum = { surum, kurulamadi };
  herkese({ t: 'yeni_surum', ...yeniSurum });
}
/** Çalışırken: yeni sürümü indirip hazır tutar; hazır olunca şerit gösterilir. */
const arkaPlandaGuncelle = () => guncelleyici?.arkaPlandaDenetle().then(() => guncelleyici?.hazir && yeniSurumBildir(guncelleyici.hazir));
cekirdek.on('surum', (surum) => {
  if (!guncelleyici || !dahaYeni(surum, app.getVersion())) return;
  yeniSurumBildir(surum);
  // Bu bilgisayarda kurulamıyorsa kendiliğinden indirilmez; kullanıcı "Yeniden dene" derse indirilir.
  if (surumZamanlayici || guncelleyici.hazir || guncelleyici.kurulamiyor) return;
  const bekle = Math.floor(Math.random() * 30 * 60 * 1000);
  gunluk(`yeni sürüm bildirildi: ${surum}, ${Math.round(bekle / 60000)} dk sonra indirilecek`);
  surumZamanlayici = setTimeout(() => {
    surumZamanlayici = null;
    void arkaPlandaGuncelle();
  }, bekle);
});

/** API yanıtlarını Chromium önbelleğine (diske, şifresiz) yazan son sürüm; sonrakiler yazmaz (ag.ts). */
const ONBELLEGE_YAZAN_SON_SURUM = '0.1.62';

/** Güncellendikten sonraki ilk açılışta bir kez haber verir ve eski sürümün diskte bıraktığı önbelleği siler. */
async function surumNotu() {
  const ayar = await ayarOku();
  if (ayar.son_surum === app.getVersion()) return;
  // Önceki sürüm bilinmiyorsa da silinir: ayar dosyası silinmiş bir eski kurulum olabilir.
  if (!ayar.son_surum || !dahaYeni(ayar.son_surum, ONBELLEGE_YAZAN_SON_SURUM)) await onbellegiTemizle().catch(yutVeKaydet('önbellek temizliği'));
  if (ayar.son_surum)
    new Notification({ title: 'Köprü güncellendi', body: `Program ${app.getVersion()} sürümüne güncellendi.`, icon: ikon() }).show();
  await ayarGuncelle({ son_surum: app.getVersion() });
}

void app.whenReady().then(async () => {
  Menu.setApplicationMenu(null);
  tepsi = new Tray(ikon());
  tepsi.on('click', () => anaPencereyiGoster());
  tepsiMenusu();
  const gizli = process.argv.includes('--gizli');
  const ayar = await ayarOku();
  sesKapali = !!ayar.ses_kapali;
  sohbetBoyutu = ayar.sohbet_boyutu ?? null;
  // Önceki çalışmadan kalan (program beklenmedik kapandıysa ya da dosya açık kaldıysa) açık fotoğraf kopyaları.
  void acilanlariSil();
  // Program her zaman Windows açılışında tepside başlar (sorulmaz); kaldırıcı bu kaydı siler.
  if (app.isPackaged) app.setLoginItemSettings({ openAtLogin: true, name: 'SYDV Mesaj', args: ['--gizli'] });

  if (app.isPackaged) {
    // Önceki çalışmada başlatılan kurulum sonuç verdiyse (program artık o sürümde ya da daha yenisinde) kaydı silinir.
    const deneme = sonucsuz(ayar.guncelleme_denemesi, app.getVersion()) ? ayar.guncelleme_denemesi : undefined;
    if (ayar.guncelleme_denemesi && !deneme) void ayarGuncelle({ guncelleme_denemesi: undefined }).catch(yutVeKaydet('kurulum denemesi kaydı'));
    guncelleyici = new Guncelleyici(
      process.env.SUNUCU_ADRESI ?? __SUNUCU__,
      gunluk,
      (d) => {
        sonGuncelleme = d;
        herkese({ t: 'guncelleme', ...d });
        // Açılıştaki güncelleme ekranı görünsün (program Windows açılışında küçültülmüş başlamış olabilir).
        // Çalışırken arka planda inen güncelleme pencereyi öne getirmez.
        if (d.durum === 'indiriliyor' && denetim) anaPencereyiGoster();
      },
      () => (cikiliyor = true),
      deneme,
      (d) => ayarGuncelle({ guncelleme_denemesi: d }),
    );
    if (!gizli) anaPencereyiGoster();
    // Yeni sürüm kurulursa program burada kapanır; kurulmadıysa (yok, indirilemedi, uzun sürdü, burada kurulamıyor)
    // eski sürümle açılır: güncelleme mesajlaşmanın önünde durmaz.
    await guncelleyici.acilistaDenetle();
    denetim = false;
    if (guncelleyici.bilinen) yeniSurumBildir(guncelleyici.bilinen);
    // Açılışta indirilemeyen (ya da açılıştan sonra yarıda kalan) güncelleme beş dakika sonra yeniden denenir; sonra saatte
    // bir denetlenir. İndirilen sürüm bilgisayar 2 dakika boştayken kurulur; bir pencerede gönderilmemiş yazı varsa beklenir
    // (kullanıcı "Şimdi güncelle" diyebilir).
    setTimeout(() => sonGuncelleme?.durum === 'hata' && void arkaPlandaGuncelle(), 5 * 60 * 1000);
    setInterval(() => void arkaPlandaGuncelle(), 60 * 60 * 1000);
    setInterval(() => {
      if (guncelleyici?.hazir && powerMonitor.getSystemIdleTime() >= 120 && !taslaklar.bekletir(Date.now())) void guncelleyici.kur();
    }, 60 * 1000);
  }

  await cekirdek.baslat();
  herkese({ t: 'asama', asama: cekirdek.asama });
  tepsiMenusu();
  void surumNotu();
  // Windows açılışında başlatıldıysa görev çubuğunda küçültülmüş açılır.
  anaPencereyiGoster(gizli && cekirdek.asama === 'hazir');
});
