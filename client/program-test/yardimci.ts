import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { _electron, type ElectronApplication, type Page } from 'playwright-core';
import WebSocket from 'ws';
import type { Durum } from '@sydv/shared';
import { pgliteDb, semaKur } from '../../server/src/db.js';
import { davetOlustur, vakifOlustur } from '../../server/src/uyelik.js';
import { uygulamaKur } from '../../server/src/uygulama.js';

/*
 * Gerçek program testlerinin düzeneği: derlenmiş Electron programı (pencereler, IPC kapısı, ana süreç) bellekteki
 * gerçek sunucuya bağlanır ve arayüzden, kullanıcının yaptığı gibi sürülür. Cekirdek düzeyindeki akışlar
 * test/uctanuca.test.ts'tedir; burada onun göremediği yer sınanır: pencereler, kilit, durum, yeniden başlatma.
 */

const SIR = 'test-sirri-test-sirri-test-sirri-123';
export const PIN = '2580';
const ISTEMCI = resolve(import.meta.dirname, '..');

export interface Sunucu {
  adres: string;
  /**
   * Tek kullanımlık davet kodu: Deneme vakfına ya da (`vakif: 'yenikent'`) aynı ildeki, müdürü olmayan Yenikent vakfına.
   */
  davet(mudur?: boolean, vakif?: 'deneme' | 'yenikent'): Promise<string>;
  /** Hesabı (ad, soyad büyük harfle) genel yönetici yapar; program yeni yetkiyi bir sonraki açılışında görür. */
  yoneticiYap(ad: string, soyad: string): Promise<void>;
  /** Hesabı kurucu (veri sorumlusu) yapar; program yeni yetkiyi bir sonraki açılışında görür. */
  kurucuYap(ad: string, soyad: string): Promise<void>;
  kapat(): Promise<void>;
}

/**
 * Durum yayınlarının izi: sunucunun yolladığı ve programların pencerelerine ilettiği son durumlar, saatleriyle. Kırılan
 * testte yazılır (hataDurumu) ve geciken durumun nerede beklediğini gösterir: sunucuda mı, programın ana sürecinde mi,
 * pencerede mi. Yalnızca kaydeder; programı yoklamaz, çünkü yoklama uyuyan ana süreci uyandırıp gecikmeyi gizler.
 */
const IZ_UZUNLUGU = 12;
const sunucuIzi: string[] = [];
const saat = (ms: number) => new Date(ms).toISOString().slice(11, 23);
const gonder = WebSocket.prototype.send;
WebSocket.prototype.send = function (this: WebSocket, ...a: Parameters<typeof gonder>) {
  if (typeof a[0] === 'string' && a[0].startsWith('{"t":"durum"')) {
    const m = JSON.parse(a[0]) as { kullanici_id: number; durum: Durum };
    sunucuIzi.push(`${saat(Date.now())} ${m.kullanici_id}:${m.durum}`);
    sunucuIzi.splice(0, sunucuIzi.length - IZ_UZUNLUGU);
  }
  return gonder.apply(this, a);
} as typeof gonder;

export async function sunucuBaslat(): Promise<Sunucu> {
  const lite = new PGlite();
  const db = pgliteDb(lite);
  await semaKur(db);
  // Cihaz kimlikleri canlıdaki gibi 127'yi geçmiş olsun: libsignal cihaz numarası olarak yalnızca 1–127'yi kabul eder.
  await db.query("SELECT setval('cihaz_id_seq', 1000)");
  const dizin = await mkdtemp(join(tmpdir(), 'kopru-program-sunucu-'));
  const { app } = await uygulamaKur(db, { tcSirri: SIR, dosyaDizini: dizin, fotoDizini: join(dizin, 'fotolar'), kayitSiniri: 1000, basvuruSiniri: 1000 });
  await app.listen({ host: '127.0.0.1', port: 0 });
  const vakifId = await vakifOlustur(db, 'DENEME', 'Merkez', 'Ankara');
  const yenikentId = await vakifOlustur(db, 'YENİKENT', 'Sincan', 'Ankara');
  return {
    adres: `http://127.0.0.1:${(app.server.address() as AddressInfo).port}`,
    davet: async (mudur = false, vakif = 'deneme') =>
      (await davetOlustur(db, SIR, { vakifId: vakif === 'deneme' ? vakifId : yenikentId, olusturanId: null, mudur })).kod,
    yoneticiYap: async (ad, soyad) => {
      await db.query('UPDATE kullanici SET yonetici = true, y_duyuru = true, y_uyelik = true, y_iller = NULL WHERE ad = $1 AND soyad = $2', [ad, soyad]);
    },
    kurucuYap: async (ad, soyad) => {
      await db.query(
        'UPDATE kullanici SET kurucu = true, yonetici = true, y_duyuru = true, y_uyelik = true, y_iller = NULL WHERE ad = $1 AND soyad = $2',
        [ad, soyad],
      );
    },
    kapat: async () => {
      await app.close();
      await lite.close();
      await rm(dizin, { recursive: true, force: true });
    },
  };
}

interface Bildirim {
  baslik: string;
  metin: string;
}

/** Açık bir program: kendi veri klasörü, ana penceresi ve ana sürecine erişim. */
export interface Program {
  app: ElectronApplication;
  ana: Page;
  /** Programın veri klasörü; aynı klasörle yeniden açmak "bilgisayarı yeniden başlatmak"tır. */
  dizin: string;
  /** Programın göstermek istediği Windows bildirimleri (testte ekrana çıkmaz, burada birikir). */
  bildirimler(): Promise<Bildirim[]>;
  /** Programın kapattığı (bildirim alanından kaldırdığı) bildirimler. */
  kapananBildirimler(): Promise<Bildirim[]>;
  /** Verilen pencereyi "önde" sayar; `null`: hiçbiri önde değil (program arkada). Başlangıçta hiçbiri önde değildir. */
  ondeSay(s: Page | null): Promise<void>;
  /** Ana pencerenin başlığı (görev çubuğunda ve Alt+Tab'da görünen). */
  anaBaslik(): Promise<string>;
  /** Görev çubuğu simgesine konan sayı rozetlerinin açıklamaları, sırayla; boş metin: rozet kaldırıldı. */
  rozetler(): Promise<string[]>;
  /** Görev çubuğunda yanıp sönme çağrıları, sırayla: hangi pencere, başladı mı (`ac`) durdu mu. Testte simge yanıp sönmez. */
  yanipSonmeler(): Promise<YanipSonme[]>;
  /** Bilgisayarın kaç saniyedir kullanılmadığı (programın 30 saniyede bir sorduğu değer). */
  bostaKal(saniye: number): Promise<void>;
  /** Windows ekranı kilitlendi (Win+L). */
  ekraniKilitle(): Promise<void>;
  /** Program kapanır (bilgisayarı kapatmak gibi); veri klasörü yerinde kalır. */
  kapat(): Promise<void>;
}

const acikProgramlar = new Set<Program>();
const dizinler = new Set<string>();
/** Açılışı süren bir program: hangi adımda olduğu ve o adıma ne zaman girdiği. */
interface Acilis {
  adim: string;
  zaman: number;
  app?: ElectronApplication;
}
/**
 * Açılışı henüz bitmemiş programlar (veri klasörüne göre). Açılışta takılan program `acikProgramlar`'a hiç girmez;
 * tanı onu buradan yazar (hataDurumu).
 */
const acilanlar = new Map<string, Acilis>();
/** Temizlik başladı: açılışı bundan sonra biten program hemen kapanır (yoksa süreci testlerden sonra açık kalırdı). */
let temizleniyor = false;

interface YanipSonme {
  /** Pencerenin sayfa adresi (`Page.url()` ile aynı). */
  adres: string;
  ac: boolean;
}

type AnaSurecDurumu = {
  __bildirimler: Bildirim[];
  __kapananlar: Bildirim[];
  __bosta: number;
  __onde: string | null;
  __rozetler: string[];
  __yananlar: YanipSonme[];
  __iletilenler: { zaman: number; kisiler: string }[];
};

/**
 * Programı verilen veri klasörüyle (yoksa yeni, boş bir klasörle) açar. `ayar`: yalnızca bu programa verilen
 * geliştirme ayarları (ör. SYDV_YANMA_SN: simgenin yeniden yanıp sönme süresi, saniye).
 */
export async function programAc(sunucu: Sunucu, dizin?: string, ayar: Record<string, string> = {}): Promise<Program> {
  dizin ??= await mkdtemp(join(tmpdir(), 'kopru-program-'));
  dizinler.add(dizin);
  const acilis: Acilis = { adim: 'Electron başlatılıyor', zaman: Date.now() };
  acilanlar.set(dizin, acilis);
  try {
    return await programiBaslat(sunucu, dizin, ayar, acilis);
  } finally {
    acilanlar.delete(dizin);
  }
}

async function programiBaslat(sunucu: Sunucu, dizin: string, ayar: Record<string, string>, acilis: Acilis): Promise<Program> {
  const adim = (ad: string) => Object.assign(acilis, { adim: ad, zaman: Date.now() });
  // Geliştirme ortamından kalan değişkenler programı başka sunucuya ya da profile yöneltmesin: sunucu yalnız deneme sunucusudur.
  const ortam = Object.fromEntries(
    Object.entries(process.env).filter(
      (e): e is [string, string] => e[1] !== undefined && !['ELECTRON_RENDERER_URL', 'SYDV_PROFIL', 'SYDV_KILIT_SN', 'SYDV_YANMA_SN'].includes(e[0]),
    ),
  );
  const app = await _electron.launch({
    args: [ISTEMCI, `--user-data-dir=${dizin}`, '--mute-audio'],
    env: { ...ortam, ...ayar, SUNUCU_ADRESI: sunucu.adres },
  });
  acilis.app = app;
  if (temizleniyor) {
    await app.close();
    throw new Error('Testler bitti; açılışı geç biten program kapatıldı');
  }
  // Program gerçekten bu klasörü kullanıyor olmalı: yoksa test, bu bilgisayardaki gerçek Köprü profiline yazardı.
  adim('veri klasörü soruluyor');
  const kullanilan = await app.evaluate(({ app: a }) => a.getPath('userData'));
  if (resolve(kullanilan) !== resolve(dizin)) {
    await app.close();
    throw new Error(`Program deneme klasörünü kullanmıyor: ${kullanilan}`);
  }
  // Bildirimler ekrana çıkmaz, kaydedilir. Boşta kalma süresi testin elindedir: yoksa sonuç, testin çalıştığı
  // bilgisayarın o an kullanılıp kullanılmadığına bağlı olurdu (10 dakikadır dokunulmamış bilgisayarda herkes Dışarıda).
  adim('ana süreç deneme ayarları kuruluyor');
  await app.evaluate(({ app: a, BrowserWindow, Notification, powerMonitor, webContents }, uzunluk) => {
    const g = globalThis as unknown as AnaSurecDurumu;
    g.__bildirimler = [];
    g.__kapananlar = [];
    g.__bosta = 0;
    g.__onde = null;
    g.__rozetler = [];
    g.__yananlar = [];
    g.__iletilenler = [];
    const izle = (w: Electron.WebContents) => {
      const ilet = w.send.bind(w);
      w.send = (kanal, ...arg) => {
        const o = arg[0] as { t?: string; kisiler?: { id: number; durum: string }[] } | undefined;
        if (o?.t === 'kisiler') {
          g.__iletilenler.push({ zaman: Date.now(), kisiler: o.kisiler!.map((k) => `${k.id}:${k.durum}`).join(' ') });
          g.__iletilenler.splice(0, g.__iletilenler.length - uzunluk);
        }
        ilet(kanal, ...arg);
      };
    };
    webContents.getAllWebContents().forEach(izle);
    a.on('web-contents-created', (_, w) => izle(w));
    Notification.prototype.show = function () {
      g.__bildirimler.push({ baslik: this.title, metin: this.body });
    };
    Notification.prototype.close = function () {
      g.__kapananlar.push({ baslik: this.title, metin: this.body });
    };
    powerMonitor.getSystemIdleTime = () => g.__bosta;
    // Hangi pencerenin önde olduğu testin elindedir: yoksa "ana pencere öndeyken bildirim çıkmaz" kuralının sonucu,
    // testin çalıştığı bilgisayarda o an hangi pencerenin açık olduğuna bağlı olurdu.
    BrowserWindow.prototype.isFocused = function () {
      return g.__onde !== null && this.webContents.getURL() === g.__onde;
    };
    // Yanıp sönme yalnızca kaydedilir (testi çalıştıranın görev çubuğu yanıp sönmesin); sayı rozeti gerçekten konur.
    BrowserWindow.prototype.flashFrame = function (ac: boolean) {
      g.__yananlar.push({ adres: this.webContents.getURL(), ac });
    };
    const rozetKoy = BrowserWindow.prototype.setOverlayIcon;
    BrowserWindow.prototype.setOverlayIcon = function (resim, aciklama) {
      g.__rozetler.push(aciklama);
      rozetKoy.call(this, resim, aciklama);
    };
  }, IZ_UZUNLUGU);
  adim('ilk pencere bekleniyor');
  const ana = await app.firstWindow();
  const p: Program = {
    app,
    ana,
    dizin,
    bildirimler: () => app.evaluate(() => (globalThis as unknown as AnaSurecDurumu).__bildirimler),
    kapananBildirimler: () => app.evaluate(() => (globalThis as unknown as AnaSurecDurumu).__kapananlar),
    ondeSay: (s) => app.evaluate((_, adres) => void ((globalThis as unknown as AnaSurecDurumu).__onde = adres), s ? s.url() : null),
    anaBaslik: () => app.evaluate(({ BrowserWindow }, adres) => BrowserWindow.getAllWindows().find((w) => w.webContents.getURL() === adres)?.getTitle() ?? '', ana.url()),
    rozetler: () => app.evaluate(() => (globalThis as unknown as AnaSurecDurumu).__rozetler),
    yanipSonmeler: () => app.evaluate(() => (globalThis as unknown as AnaSurecDurumu).__yananlar),
    bostaKal: (saniye) => app.evaluate((_, sn) => void ((globalThis as unknown as AnaSurecDurumu).__bosta = sn), saniye),
    ekraniKilitle: () => app.evaluate(({ powerMonitor }) => void powerMonitor.emit('lock-screen')),
    kapat: async () => {
      acikProgramlar.delete(p);
      await app.close();
    },
  };
  acikProgramlar.add(p);
  return p;
}

/**
 * Kırılan testin tanısı: açık programların her penceresinin ekran görüntüsünü ve görünen metnini, ardından programın
 * hata günlüğünün sonunu `program-test/hata/` altına yazar (kopru.test.ts → afterEach). Açılışı bitmemiş program da
 * yazılır: hangi açılış adımında, kaç saniyedir beklediği (test içinde açılan bir programın takılması böyle görünür). Günlük, pencerede görünmeyeni
 * gösterir: yutulan hataları ve iş sırasında takılan işi ("sıra bekliyor…", bkz. src/main/sira.ts). CI bu klasörü yapıt
 * olarak yükler (.github/workflows/denetim.yml): test yerelde geçip CI'da kırıldığında takılan adım buradan okunur.
 * İçerik deneme hesaplarıdır; klasör depoya girmez.
 * Her adım beş saniyeyle sınırlıdır: takılmış bir program tanıyı da takmasın (ana süreci yanıt vermiyorsa bu yazılır).
 */
const HATA_DIZINI = join(import.meta.dirname, 'hata');
const GUNLUK_SATIRI = 40;
let hataNo = 0;
export async function hataDurumu(testAdi: string): Promise<void> {
  const sureli = <T>(is: Promise<T>) => Promise.race([is, new Promise<never>((_, red) => setTimeout(() => red(new Error('5 saniyede yanıt yok')), 5000))]);
  const hata = (e: unknown) => (e instanceof Error ? e.message : String(e)).split('\n', 1)[0]!;
  await mkdir(HATA_DIZINI, { recursive: true });
  const on = `${String(++hataNo).padStart(2, '0')}-${testAdi.replace(/[^\p{L}\p{N}]+/gu, '-').slice(0, 60)}`;
  const satirlar = [`test: ${testAdi}`, `yazılmaya başlandı: ${saat(Date.now())} (UTC)`, `sunucunun son yolladığı durumlar: ${sunucuIzi.join(' | ') || '(yok)'}`];
  let pn = 0;
  /** Programın ana süreci, her penceresi (görüntü ve metin) ve hata günlüğünün sonu. */
  const programiYaz = async (dizin: string, app: ElectronApplication | undefined, ek = '') => {
    pn++;
    const ana = app
      ? await sureli(app.evaluate(({ BrowserWindow }) => `${BrowserWindow.getAllWindows().length} pencere`)).catch((e) => `ANA SÜREÇ: ${hata(e)}`)
      : 'Electron süreci henüz başlamadı';
    satirlar.push('', `program ${pn} (${dizin}): ${ek}${ana}`);
    const iletilen = app ? await sureli(app.evaluate(() => (globalThis as unknown as Partial<AnaSurecDurumu>).__iletilenler ?? [])).catch(() => []) : [];
    satirlar.push(`  pencerelere son iletilen kişi durumları: ${iletilen.map((i) => `${saat(i.zaman)} ${i.kisiler}`).join(' | ') || '(yok)'}`);
    let wn = 0;
    for (const w of app?.windows() ?? []) {
      wn++;
      const dosya = `${on}-p${pn}-w${wn}.png`;
      const metin = await sureli(w.evaluate(() => document.body.innerText.slice(0, 1500))).catch((e) => `(${hata(e)})`);
      const goruntu = await sureli(w.screenshot({ path: join(HATA_DIZINI, dosya) })).then(() => dosya, (e) => `(${hata(e)})`);
      satirlar.push(`  pencere ${wn}: ${w.url()}`, `    görüntü: ${goruntu}`, `    metin: ${metin.replace(/\s*\n+\s*/g, ' ⏎ ')}`);
    }
    const gunluk = (await readFile(join(dizin, 'hata.log'), 'utf8').catch(() => '')).trimEnd();
    satirlar.push(`  hata.log (son ${GUNLUK_SATIRI} satır):`, ...(gunluk ? gunluk.split('\n').slice(-GUNLUK_SATIRI) : ['(boş)']).map((l) => `    ${l}`));
  };
  for (const p of acikProgramlar) await programiYaz(p.dizin, p.app);
  // Açılışı bitmemiş programlar: takıldıkları adım ve o adımda ne kadar süredir bekledikleri.
  for (const [dizin, a] of acilanlar) {
    const pid = a.app?.process().pid;
    const sn = Math.round((Date.now() - a.zaman) / 1000);
    await programiYaz(dizin, a.app, `AÇILIŞI BİTMEDİ: "${a.adim}" adımında ${sn} sn'dir${pid ? ` (süreç ${pid})` : ''}; `);
  }
  await writeFile(join(HATA_DIZINI, `${on}.txt`), satirlar.join('\n') + '\n');
}

/** Açık kalan programları kapatır, veri klasörlerini siler (afterAll). */
export async function temizle() {
  temizleniyor = true;
  for (const p of [...acikProgramlar]) await p.kapat().catch(() => {});
  // Açılışta takılıp kalan program da kapanır; Electron'u henüz başlamamış olan, başlayınca kendini kapatır.
  for (const a of acilanlar.values()) await a.app?.close().catch(() => {});
  for (const d of dizinler) await rm(d, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }).catch(() => {});
  dizinler.clear();
}

/* ---------- Arayüz adımları ---------- */

/** PIN'i ekrandaki tuş takımından yazar. */
export async function pinYaz(s: Page, pin = PIN) {
  for (const rakam of pin) await s.getByRole('button', { name: rakam, exact: true }).click();
}

const anaEkran = (s: Page) => s.getByPlaceholder('Kişi ya da vakıf ara').waitFor();

export interface Kimlik {
  tc: string;
  ad: string;
  soyad: string;
  kod: string;
}

/** İlk açılış: karşılama → kimlik → yol ("Davet kodum var") → davet kodu → "Katıl". */
async function kimlikGir(p: Pick<Program, 'ana'>, k: Kimlik) {
  const s = p.ana;
  await s.getByRole('button', { name: 'Başlayalım' }).click();
  await s.getByPlaceholder('11 haneli numaranız').fill(k.tc);
  await s.getByLabel('Ad', { exact: true }).fill(k.ad);
  await s.getByLabel('Soyad', { exact: true }).fill(k.soyad);
  await s.locator('form select').selectOption('Büro Görevlisi');
  await s.getByRole('button', { name: 'Devam' }).click();
  await s.getByRole('button', { name: 'Davet kodum var' }).click();
  await s.getByLabel('Davet kodu').fill(k.kod);
  await s.getByRole('checkbox').check();
  await s.getByRole('button', { name: 'Katıl' }).click();
}

/** PIN'i iki kez yazar, ana ekranı bekler. */
async function pinBelirle(p: Pick<Program, 'ana'>) {
  const s = p.ana;
  await s.getByRole('heading', { name: 'PIN belirleyin' }).waitFor();
  await pinYaz(s, PIN);
  await s.getByRole('heading', { name: 'PIN’i tekrar girin' }).waitFor();
  await pinYaz(s, PIN);
  await anaEkran(s);
}

/** Yeni üye: davet koduyla katılır, PIN belirler, ana ekrana gelir. */
export async function kayitOl(p: Pick<Program, 'ana'>, k: Kimlik) {
  await kimlikGir(p, k);
  await pinBelirle(p);
}

/**
 * Hesabın ikinci bilgisayarı: `yeni` karşılamadaki kısa yoldan yalnızca T.C. ile girer, `eski` bilgisayarda çıkan isteği
 * kullanıcı PIN'iyle onaylar. `tasin`: onay penceresinde "Yeni bilgisayara taşınıyorum" seçilir (seçilmezse varsayılan
 * kalır). İki ekranda görünen onay kodlarını (aynı olmalıdır) ve pencere açıldığında seçili olan seçeneği döndürür.
 */
export async function ikinciBilgisayariEkle(
  yeni: Program,
  eski: Program,
  k: Pick<Kimlik, 'tc'>,
  tasin = false,
): Promise<{ yenideki: string; eskideki: string; varsayilan: 'ikisi' | 'tasinma' }> {
  await yeni.ana.getByRole('button', { name: 'Başka bilgisayarımda Köprü açık' }).click();
  await yeni.ana.getByPlaceholder('11 haneli numaranız').fill(k.tc);
  await yeni.ana.getByRole('button', { name: 'Devam' }).click();
  await yeni.ana.getByRole('heading', { name: 'Diğer bilgisayarınızdan onaylayın' }).waitFor();
  const yenideki = ((await yeni.ana.locator('.onay-kodu').textContent()) ?? '').replace(/\D/g, '');
  await eski.ana.getByText('Yeni giriş isteği').waitFor();
  const eskideki = ((await eski.ana.locator('.onay-kodu').textContent()) ?? '').replace(/\D/g, '');
  const tasinma = eski.ana.getByRole('radio', { name: /Yeni bilgisayara taşınıyorum/ });
  const varsayilan = (await eski.ana.getByRole('radio', { name: /İki bilgisayarı da kullanacağım/ }).isChecked()) ? 'ikisi' : 'tasinma';
  if (tasin) await tasinma.check();
  await eski.ana.getByRole('button', { name: 'Onayla', exact: true }).click();
  await eski.ana.getByRole('dialog', { name: 'PIN' }).waitFor();
  await pinYaz(eski.ana, PIN);
  await pinBelirle(yeni);
  return { yenideki, eskideki, varsayilan };
}

/** Kilit ekranında PIN girer, ana ekranı bekler. */
/** Kilit ekranı (karşılama günün saatine göre değişir; ekranın adı değişmez). */
export const kilitEkrani = (p: Pick<Program, 'ana'>) => p.ana.getByRole('main', { name: 'Köprü kilitli' });

export async function kilidiAc(p: Program) {
  await kilitEkrani(p).waitFor();
  await pinYaz(p.ana, PIN);
  await anaEkran(p.ana);
}

/** Kişiyi arayıp sohbet penceresini açar (satıra çift tıklayarak). */
export async function sohbetAc(p: Program, adSoyad: string): Promise<Page> {
  const pencere = p.app.waitForEvent('window');
  await p.ana.getByPlaceholder('Kişi ya da vakıf ara').fill(adSoyad);
  await kisiSatiri(p, adSoyad).dblclick();
  const s = await pencere;
  await s.getByPlaceholder('Mesaj yazın…').waitFor();
  await p.ana.getByPlaceholder('Kişi ya da vakıf ara').fill('');
  return s;
}

/**
 * Listedeki grubun ya da çoklu sohbetin penceresini açar (satıra çift tıklayarak). `eski`: üyesi olunmayan sohbet;
 * penceresinde yazma alanı yerine "yeni mesaj gönderemezsiniz" şeridi durur.
 */
export async function grupSohbetiAc(p: Program, ad: string, eski = false): Promise<Page> {
  const pencere = p.app.waitForEvent('window');
  await kisiSatiri(p, ad).dblclick();
  const s = await pencere;
  await (eski ? s.locator('.engel-serit', { hasText: 'yeni mesaj gönderemezsiniz' }) : s.getByPlaceholder('Mesaj yazın…')).waitFor();
  return s;
}

/**
 * Pencereyi kullanıcının × düğmesiyle kapattığı gibi kapatır. Sayfayı Playwright'tan kapatmak pencereyi yok eder,
 * `close` olayını atlar: çoklu sohbetten çıkış sorusu o olaya bağlıdır.
 */
export async function pencereyiKapat(p: Program, s: Page) {
  // Az önce kapanmış bir pencere, sayfası yok edilmiş olarak bir an daha listede durabilir.
  await p.app.evaluate(
    ({ BrowserWindow }, adres) => BrowserWindow.getAllWindows().find((w) => !w.webContents.isDestroyed() && w.webContents.getURL() === adres)?.close(),
    s.url(),
  );
}

/**
 * Elle bakmak için: KOPRU_GORSEL bir klasörse pencerenin o anki görüntüsünü oraya `<ad>.png` olarak yazar
 * (`KOPRU_GORSEL=<klasör> npm run test:program`); yoksa bir şey yapmaz.
 */
export async function deneGorseli(s: Page, ad: string) {
  const dizin = process.env.KOPRU_GORSEL;
  if (!dizin) return;
  await mkdir(dizin, { recursive: true });
  await s.screenshot({ path: join(dizin, `${ad}.png`) });
}

const hatirlatmaSayfasi = (p: Program) => p.app.windows().find((s) => !s.isClosed() && s.url().endsWith('#/hatirlatma'));
/** Zamanı gelen hatırlatıcıların penceresi açık mı? */
export const hatirlatmaAcik = (p: Program) => !!hatirlatmaSayfasi(p);

/** Zamanı gelen hatırlatıcıların penceresi; açılana dek bekler. */
export async function hatirlatmaPenceresi(p: Program, ms = 15_000): Promise<Page> {
  for (const son = Date.now() + ms; ; await new Promise((r) => setTimeout(r, 100))) {
    const s = hatirlatmaSayfasi(p);
    if (s) return s;
    if (Date.now() > son) throw new Error('Hatırlatıcı penceresi açılmadı');
  }
}

/** Sohbet penceresinde mesaj yazıp gönderir; kendi balonunun görünmesini bekler. */
export async function mesajYaz(sohbet: Page, metin: string) {
  await sohbet.getByPlaceholder('Mesaj yazın…').fill(metin);
  await sohbet.getByRole('button', { name: 'Gönder', exact: true }).click();
  await sohbet.locator('.balon.giden', { hasText: metin }).waitFor();
}

/** Ana penceredeki listede kişinin satırı. */
export const kisiSatiri = (p: Program, adSoyad: string) => p.ana.locator('.satir', { hasText: adSoyad }).first();

/** Kişi, bu programın listesinde verilen durumda görünene kadar bekler. */
export const kisiDurumu = (p: Program, adSoyad: string, durum: Durum, ms = 10_000) =>
  kisiSatiri(p, adSoyad).locator(`.avatar-nokta.${durum}`).waitFor({ timeout: ms });

const durumSecici = (p: Program) => p.ana.locator('.durum-secici select');

/** Programın kendi durumu (ana penceredeki seçici) verilen değer olana kadar bekler. */
export const kendiDurumu = (p: Program, durum: Durum, ms = 10_000) => p.ana.locator(`.durum-secici.${durum}`).waitFor({ timeout: ms });

/** Kullanıcı durumunu elle seçer. */
export const durumSec = (p: Program, durum: Durum) => durumSecici(p).selectOption(durum);
