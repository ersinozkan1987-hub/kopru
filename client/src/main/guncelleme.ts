import { spawn } from 'node:child_process';
import { copyFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import type { Readable, Writable } from 'node:stream';
import { app, BrowserWindow, net, screen, type ClientRequest } from 'electron';
import electronUpdater from 'electron-updater';
import type { GuncellemeDurumu } from '../ortak';
import { hataMetni } from './gunluk';
import { bildirimiDogrula, dosyaOzeti } from './imza';
import { kurulamiyor, sonrakiDeneme, sonucsuz, type KurulumDenemesi } from './kurulumDenemesi';

/** Güncelleme denetimi en çok bu kadar sürer. */
const DENETIM_MS = 15_000;
/** Ağdan bu süre boyunca hiç veri gelmeyen indirme kesilir; sonra yeniden denenir. */
export const DURGUN_INDIRME_MS = 60_000;
/** Açılış, ilerleyen bir indirmeyi en çok bu kadar bekler; sonra program açılır, indirme arka planda sürer. */
export const ACILIS_BEKLEME_MS = 2 * 60_000;

/** `is` bitene kadar, en çok `ms` bekler; süre dolarsa `dolunca`nın sonucunu döner (ya da hatasını verir). */
async function sureyle<T, S>(is: Promise<T>, ms: number, dolunca: () => S): Promise<T | S> {
  let zamanlayici!: NodeJS.Timeout;
  const sinir = new Promise<void>((coz) => (zamanlayici = setTimeout(coz, ms))).then(dolunca);
  try {
    return await Promise.race([is, sinir]);
  } finally {
    clearTimeout(zamanlayici);
  }
}

/**
 * Otomatik güncelleme: kullanıcıya sorulmadan kurulur (SYDV DEPP'teki gibi), ama mesajlaşmanın önünde durmaz.
 *
 * Sunucudaki latest.yml, Ed25519 ile imzalanır (latest.yml.imza). Gizli anahtar yalnızca yayınlayanın
 * bilgisayarındadır; açık anahtar imza.ts içinde. İmza ya da indirilen kurulum dosyasının SHA-512 özeti
 * tutmazsa güncelleme kurulmaz.
 *
 * - Açılışta: yeni sürüm varsa program açılmadan indirilip kurulur ve yeniden başlar. Sunucuya ulaşılamazsa,
 *   güncelleme indirilemezse, indirme uzun sürerse ya da bu bilgisayarda kurulamıyorsa program eski sürümle açılır.
 * - Çalışırken: saatte bir denetlenir; yeni sürüm arka planda indirilir, bilgisayar 2 dakika boşta
 *   kalınca kurulur (ya da programdan çıkışta).
 * - Kurulum art arda sonuçsuz kalırsa kendiliğinden kurulmaz (kurulumDenemesi.ts); kullanıcı isterse dener.
 * - Kademeli dağıtım: bildirimdeki `stagingPercentage` sürümü bilgisayarların yalnızca o yüzdesine açar; payı
 *   gelmeyen bilgisayarda kütüphane "yeni sürüm yok" der (deploy/surum-kademe.sh).
 *
 * Kütüphane kurulum dosyasının yalnızca değişen parçalarını indirir (140 MB yerine birkaç MB); bunun için eski
 * kurulum dosyası ile onun blockmap'i bilgisayarda birbirini tutmalıdır. Tutmazsa ya da blockmap sunucuda da
 * yoksa dosyanın tamamı iner. Hangisinin olduğu günlükten okunur: inen boyut ve kütüphanenin vazgeçme nedeni.
 *
 * Kütüphanenin kendi süre sınırı Electron'da çalışmaz: ağdaki bir süzgeç bağlantıyı koparmadan veriyi keserse isteği
 * sonsuza dek bekler, sonraki denemeler de aynı isteği bekler. Bu yüzden denetim ve indirme burada sınırlanır
 * (bkz. istekleriKes).
 */
export class Guncelleyici {
  private readonly au = electronUpdater.autoUpdater;
  private dogrulanan: { surum: string; sha512: string } | null = null;
  /** Son indirmede ağdan gelen bayt sayısı. */
  private inen = 0;
  /** Ağdan veri geldikçe çağrılır: durgunluk süresini baştan başlatır. */
  private ilerledi = () => {};
  /** Süren indirme. Açılış, saatlik denetim ve "Şimdi güncelle" aynı indirmeyi bekler. */
  private indirme: Promise<void> | null = null;
  /** Kütüphanenin yanıtı bitmemiş istekleri ve yanıtları (henüz gelmediyse null). */
  private readonly istekler = new Map<ClientRequest, Readable | null>();
  /** Yanıtların aktarıldığı akışlar (sonu, inen dosya). */
  private readonly hedefler = new Set<Writable>();
  /** İndirilip doğrulanmış, kurulmayı bekleyen sürüm. */
  hazir: string | null = null;
  /** İndirilen kurulum dosyasının klasörü (güncelleme penceresi buraya kopyalanır). */
  private kurulumDizini: string | null = null;
  /** Açılışta görülen, kurulmamış yeni sürüm (indirilemedi ya da bu bilgisayarda kurulamıyor). */
  bilinen: string | null = null;
  private kuruluyor = false;

  constructor(
    private readonly sunucu: string,
    private readonly gunluk: (m: string) => void,
    private readonly bildir: (d: GuncellemeDurumu) => void,
    /** Kurulumdan hemen önce: pencerelerin kapanmasını engelleyen tepsi davranışı kapatılır. */
    private readonly cikisaHazirla: () => void,
    /** Önceki çalışmadan kalan kurulum denemesi (ayar dosyasından) ve yenisini oraya yazan işlev. */
    private deneme?: KurulumDenemesi,
    private readonly denemeYaz: (d: KurulumDenemesi) => Promise<void> = async () => {},
  ) {
    if (sonucsuz(deneme, app.getVersion())) gunluk(`önceki güncelleme kurulamadı: ${deneme.surum} (${deneme.sayi}. deneme)`);
    this.au.setFeedURL({ provider: 'generic', url: `${sunucu}/indir/` });
    this.au.autoDownload = false;
    this.au.autoInstallOnAppQuit = false;
    // Web kurulumu kullanılmıyor; açık kalırsa kütüphane her indirmede uyarı yazar.
    this.au.disableWebInstaller = true;
    // Kütüphanenin uyarı ve hataları günlüğe geçer (ilk satırları). Denetim hatalarını çağıran zaten yazdığı için
    // yalnızca indirme başladıktan sonrası alınır.
    const yaz = (m: unknown) => {
      if (this.dogrulanan) this.gunluk(`güncelleyici: ${String(m).split('\n', 1)[0]}`);
    };
    this.au.logger = { info: () => {}, warn: yaz, error: yaz };
    this.istekleriIzle();
    this.au.on('download-progress', (p) => {
      this.inen = p.transferred;
      if (this.dogrulanan) this.bildir({ durum: 'indiriliyor', surum: this.dogrulanan.surum, yuzde: Math.round(p.percent) });
    });
  }

  private async getir(yol: string): Promise<string> {
    try {
      const r = await net.fetch(`${this.sunucu}/indir/${yol}`, { cache: 'no-store', signal: AbortSignal.timeout(DENETIM_MS) });
      if (!r.ok) throw new Error(`${yol} alınamadı (${r.status})`);
      return await r.text();
    } catch (e) {
      throw e instanceof Error && e.name === 'TimeoutError' ? new Error('zaman aşımı', { cause: e }) : e;
    }
  }

  /**
   * Kütüphanenin açtığı istekler ve gelen veri izlenir. Kütüphanenin ilerleme olayına (download-progress) güvenilmez:
   * boyu bildirilmeyen yanıtta (ağdaki süzgeç yeniden paketlerse), tek parça değişmişse ve eski kurulum dosyasından uzun
   * bir parça kopyalanırken hiç gelmez; sağlam indirme her denemede kesilir, program bir daha güncellenemezdi.
   * İstek açan parça türlerde yoktur; varlığını guncelleme.test.ts sınar.
   */
  private istekleriIzle() {
    const acan = (this.au as unknown as { httpExecutor?: { createRequest(...a: unknown[]): ClientRequest } }).httpExecutor;
    if (!acan) return;
    const asil = acan.createRequest.bind(acan);
    acan.createRequest = (...a) => {
      const r = asil(...a);
      const bitti = () => this.istekler.delete(r);
      this.istekler.set(r, null);
      r.on('error', bitti);
      r.on('abort', bitti);
      // Kütüphanenin dinleyicisinden önce: yanıtı nereye aktardığı görülsün.
      r.prependListener('response', (yanit) => {
        const y = yanit as unknown as Readable;
        if (this.istekler.has(r)) this.istekler.set(r, y);
        const aktar = y.pipe.bind(y) as (hedef: Writable, s?: { end?: boolean }) => Writable;
        y.pipe = ((hedef: Writable, s?: { end?: boolean }) => {
          this.hedefler.add(hedef);
          hedef.on('close', () => this.hedefler.delete(hedef));
          return aktar(hedef, s);
        }) as typeof y.pipe;
      });
      r.on('response', (y) => {
        y.on('data', () => this.ilerledi());
        y.on('end', bitti);
      });
      return r;
    };
  }

  /**
   * Kütüphanenin süren isteklerini hatayla bitirir. Yalnızca beklemekten vazgeçmek yetmez: kütüphane takılan indirmeyi
   * sürüyor sayar ve her yeni denemede onu bekler. İptal belirteci (CancellationToken) değişen parçaların indirilmesini,
   * oturumun bağlantılarını kapatmak (closeAllConnections) da süren isteği kesmiyor; ikisi de denendi. Aktarılan akışlar
   * da kapatılır: kütüphane yarım dosyayı açık bırakır, her takılan denemede disk biraz daha dolardı.
   */
  private istekleriKes(neden: string) {
    for (const r of this.istekler.keys()) {
      r.abort();
      r.emit('error', new Error(neden));
    }
    this.istekler.clear();
    for (const h of this.hedefler) h.destroy(new Error(neden));
    this.hedefler.clear();
  }

  /** Ağdan veri bekleniyor mu; değilse (yanıt bitti ya da disk yavaş olduğu için durduruldu) bekleten bu bilgisayardır. */
  private get agBekleniyor(): boolean {
    return [...this.istekler.values()].some((y) => !y?.isPaused());
  }

  /** Yeni ve imzası geçerli bir sürüm varsa onu döner. */
  private async yeniSurum(): Promise<{ surum: string; sha512: string } | null> {
    const sonuc = await sureyle(this.au.checkForUpdates(), DENETIM_MS, () => {
      if (!this.indirme) this.istekleriKes('zaman aşımı');
      throw new Error('zaman aşımı');
    });
    if (!sonuc?.isUpdateAvailable) return null;
    const d = bildirimiDogrula(await this.getir('latest.yml'), await this.getir('latest.yml.imza'));
    // electron-updater'ın okuduğu bildirim ile imzalı bildirim aynı olmalı
    if (d.surum !== sonuc.updateInfo.version || d.sha512 !== sonuc.updateInfo.sha512)
      throw new Error('Güncelleme bildirimi imzalı olanla uyuşmuyor');
    return d;
  }

  /** İndirir; ağdan DURGUN_INDIRME_MS boyunca veri gelmezse keser ve hata verir. */
  private async indir(): Promise<string[]> {
    const iptal = new electronUpdater.CancellationToken();
    let durgun!: NodeJS.Timeout;
    const takildi = new Promise<never>((_, red) => {
      durgun = setTimeout(() => {
        if (!this.agBekleniyor) return void durgun.refresh();
        red(new Error('indirme ilerlemiyor'));
        // İptal, kütüphanenin kesilen indirmeyi hemen baştan (dosyanın tamamıyla) denemesini önler.
        iptal.cancel();
        this.istekleriKes('indirme ilerlemiyor');
      }, DURGUN_INDIRME_MS);
    });
    this.ilerledi = () => void durgun.refresh();
    try {
      return await Promise.race([this.au.downloadUpdate(iptal), takildi]);
    } finally {
      this.ilerledi = () => {};
      clearTimeout(durgun);
    }
  }

  private indirVeDogrula(d: { surum: string; sha512: string }): Promise<void> {
    return (this.indirme ??= this.indirmeyiYurut(d).finally(() => (this.indirme = null)));
  }

  /** İndirir ve indirilen dosyanın özetini imzalı bildirimle karşılaştırır. */
  private async indirmeyiYurut(d: { surum: string; sha512: string }): Promise<void> {
    this.dogrulanan = d;
    this.inen = 0;
    const baslangic = Date.now();
    const dosyalar = await this.indir();
    const sure = (Date.now() - baslangic) / 1000;
    const kurulum = dosyalar.find((f) => f.toLowerCase().endsWith('.exe'));
    if (!kurulum || (await dosyaOzeti(kurulum)) !== d.sha512) throw new Error('İndirilen güncelleme doğrulanamadı');
    this.gunluk(`güncelleme indirildi: ${d.surum} (${(this.inen / 1024 ** 2).toFixed(1)} MB, ${sure.toFixed(1)} sn)`);
    this.hazir = d.surum;
    this.kurulumDizini = dirname(kurulum);
  }

  /**
   * Program kapalıyken "Köprü güncelleniyor" penceresini gösteren küçük program (guncelleme-penceresi/).
   * Program klasöründen çalışsaydı dosyayı kilitler ve kurulumu bozabilirdi; bu yüzden kurulum
   * dosyasının indirildiği klasöre kopyalanıp oradan çalıştırılır. Açılamazsa güncelleme yine sürer.
   */
  private pencereyiAc() {
    if (!app.isPackaged || !this.kurulumDizini || !this.hazir) return;
    try {
      const hedef = join(this.kurulumDizini, 'kopru-guncelleme.exe');
      copyFileSync(join(process.resourcesPath, 'kopru-guncelleme.exe'), hedef);
      const odakli = BrowserWindow.getFocusedWindow();
      const w = odakli ?? BrowserWindow.getAllWindows().find((x) => x.isVisible() && !x.isMinimized());
      const args = ['--surum', this.hazir];
      if (w) {
        const b = w.getBounds();
        // Pencere programı fiziksel pikselle çalışır (ekran ölçeği %125 / %150 olabilir).
        const orta = screen.dipToScreenPoint({ x: b.x + Math.round(b.width / 2), y: b.y + Math.round(b.height / 2) });
        args.push('--x', String(orta.x), '--y', String(orta.y));
      }
      if (odakli) args.push('--odak');
      spawn(hedef, args, { detached: true, stdio: 'ignore' }).unref();
    } catch (e) {
      this.gunluk(`güncelleme penceresi açılamadı: ${hataMetni(e)}`);
    }
  }

  /** Kurulum bu bilgisayarda art arda sonuçsuz kaldı: kendiliğinden kurulmaz. */
  get kurulamiyor(): boolean {
    return kurulamiyor(this.deneme, app.getVersion());
  }

  /**
   * Kurulumu başlatır; program kapanır. `elle`: kullanıcı istedi ("Şimdi güncelle", "Yeniden dene"). Kendiliğinden
   * kurulum (açılışta, boşta, çıkışta) bu bilgisayarda kurulamıyorsa yapılmaz: false döner, program açık kalır.
   */
  async kur(elle = false): Promise<boolean> {
    if (!this.hazir || this.kuruluyor || (!elle && this.kurulamiyor)) return false;
    this.kuruluyor = true;
    this.cikisaHazirla();
    this.deneme = sonrakiDeneme(this.deneme, app.getVersion(), this.hazir, Date.now());
    // Deneme kurulumdan önce diske yazılır: kurulum sonuçsuz kalırsa sonraki açılış bunu oradan anlar. Yazılamazsa
    // kurulum yine yapılır (sayılmayan bir deneme, yapılmayan bir güncellemeden iyidir).
    await this.denemeYaz(this.deneme).catch((e) => this.gunluk(`kurulum denemesi yazılamadı: ${hataMetni(e)}`));
    this.gunluk(`güncelleme kuruluyor: ${app.getVersion()} → ${this.hazir}`);
    this.bildir({ durum: 'kuruluyor', surum: this.hazir });
    this.pencereyiAc();
    setImmediate(() => this.au.quitAndInstall(true, true));
    return true;
  }

  /**
   * Açılış denetimi. Yeni sürüm kuruluyorsa program kapanacağı için dönmez; öteki bütün durumlarda döner ve program
   * açılır: yeni sürüm yok, sunucuya ulaşılamadı, güncelleme indirilemedi ya da doğrulanamadı (çalışırken yeniden
   * denenir), indirme uzun sürüyor (arka planda sürer), bu bilgisayarda kurulamıyor. Son üç durumda `bilinen` görülen
   * sürümü taşır.
   */
  async acilistaDenetle(): Promise<void> {
    this.bildir({ durum: 'denetleniyor' });
    let d: { surum: string; sha512: string } | null;
    try {
      d = await sureyle(this.yeniSurum(), DENETIM_MS, () => {
        throw new Error('zaman aşımı');
      });
    } catch (e) {
      // Sunucuya ulaşılamıyor ya da imza tutmuyor: program açılır, çalışırken yeniden denenir.
      this.gunluk(`güncelleme denetlenemedi: ${hataMetni(e)}`);
      return;
    }
    if (!d) return;
    this.gunluk(`yeni sürüm bulundu: ${d.surum}`);
    this.bilinen = d.surum;
    if (this.kurulamiyor) {
      this.gunluk(`güncelleme bu bilgisayarda kurulamıyor; program ${app.getVersion()} sürümüyle açılıyor`);
      return;
    }
    this.bildir({ durum: 'indiriliyor', surum: d.surum, yuzde: 0 });
    const indirme = this.indirVeDogrula(d);
    try {
      if ((await sureyle(indirme, ACILIS_BEKLEME_MS, () => 'uzadi' as const)) === 'uzadi') {
        this.gunluk(`güncelleme hâlâ iniyor; program ${app.getVersion()} sürümüyle açılıyor, indirme sürüyor`);
        void this.sonucuBildir(indirme, d.surum);
        return;
      }
    } catch (e) {
      // Program eski sürümle açılır; güncelleme çalışırken yeniden denenir (arkaPlandaDenetle).
      this.gunluk(`güncelleme kurulamadı: ${hataMetni(e)}`);
      this.bildir({ durum: 'hata', mesaj: hataMetni(e) });
      return;
    }
    if (await this.kur()) await new Promise(() => {}); // program kapanıyor
  }

  /**
   * "Şimdi güncelle" ve "Yeniden dene": beklemeden denetler, indirir ve kurar (bu bilgisayarda kurulamıyor olsa da:
   * kullanıcı istedi). Yeni sürüm yoksa 'guncel'.
   */
  async simdiGuncelle(): Promise<'guncel' | 'kuruluyor'> {
    if (!this.hazir) {
      const d = await this.yeniSurum();
      // Denetim sürerken önceki indirme bitmiş olabilir: yenisi inmeye başlasaydı hazır dosyayı silerdi.
      if (!this.hazir) {
        if (!d) return 'guncel';
        this.bildir({ durum: 'indiriliyor', surum: d.surum, yuzde: 0 });
        await this.indirVeDogrula(d);
      }
    }
    await this.kur(true);
    return 'kuruluyor';
  }

  /**
   * Çalışırken: indirip hazır tutar; kurulum, çağıranın seçtiği anda kur() ile yapılır. İndirme ilerlerken
   * pencerelere yüzde gider; bu yüzden sonu da ('hazir' ya da 'hata') bildirilir, yoksa düğme yüzdede kalır.
   * Bu bilgisayarda kurulamıyorsa indirilmez: kurulmayacak dosya her saat yeniden inmesin.
   */
  async arkaPlandaDenetle(): Promise<boolean> {
    if (this.hazir) return true;
    if (this.kurulamiyor) return false;
    try {
      const d = await this.yeniSurum();
      if (this.hazir) return true; // denetim sürerken önceki indirme bitti
      if (!d) return false;
      return await this.sonucuBildir(this.indirVeDogrula(d), d.surum);
    } catch (e) {
      return this.arkaPlanHatasi(e);
    }
  }

  private async sonucuBildir(indirme: Promise<void>, surum: string): Promise<boolean> {
    try {
      await indirme;
    } catch (e) {
      return this.arkaPlanHatasi(e);
    }
    this.bildir({ durum: 'hazir', surum });
    return true;
  }

  private arkaPlanHatasi(e: unknown): false {
    this.gunluk(`arka plan güncellemesi: ${hataMetni(e)}`);
    this.bildir({ durum: 'hata', mesaj: hataMetni(e) });
    return false;
  }
}
