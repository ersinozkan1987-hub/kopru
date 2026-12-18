import { spawn } from 'node:child_process';
import { copyFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { app, BrowserWindow, net, screen } from 'electron';
import electronUpdater from 'electron-updater';
import type { GuncellemeDurumu } from '../ortak';
import { hataMetni } from './gunluk';
import { bildirimiDogrula, dosyaOzeti } from './imza';
import { kurulamiyor, sonrakiDeneme, sonucsuz, type KurulumDenemesi } from './kurulumDenemesi';

/**
 * Otomatik güncelleme: kullanıcıya sorulmadan kurulur (SYDV DEPP'teki gibi), ama mesajlaşmanın önünde durmaz.
 *
 * Sunucudaki latest.yml, Ed25519 ile imzalanır (latest.yml.imza). Gizli anahtar yalnızca yayınlayanın
 * bilgisayarındadır; açık anahtar imza.ts içinde. İmza ya da indirilen kurulum dosyasının SHA-512 özeti
 * tutmazsa güncelleme kurulmaz.
 *
 * - Açılışta: yeni sürüm varsa program açılmadan indirilip kurulur ve yeniden başlar. Sunucuya ulaşılamazsa,
 *   güncelleme indirilemezse ya da bu bilgisayarda kurulamıyorsa program eski sürümle açılır.
 * - Çalışırken: saatte bir denetlenir; yeni sürüm arka planda indirilir, bilgisayar 2 dakika boşta
 *   kalınca kurulur (ya da programdan çıkışta).
 * - Kurulum art arda sonuçsuz kalırsa kendiliğinden kurulmaz (kurulumDenemesi.ts); kullanıcı isterse dener.
 * - Kademeli dağıtım: bildirimdeki `stagingPercentage` sürümü bilgisayarların yalnızca o yüzdesine açar; payı
 *   gelmeyen bilgisayarda kütüphane "yeni sürüm yok" der (deploy/surum-kademe.sh).
 *
 * Kütüphane kurulum dosyasının yalnızca değişen parçalarını indirir (140 MB yerine birkaç MB); bunun için eski
 * kurulum dosyası ile onun blockmap'i bilgisayarda birbirini tutmalıdır. Tutmazsa ya da blockmap sunucuda da
 * yoksa dosyanın tamamı iner. Hangisinin olduğu günlükten okunur: inen boyut ve kütüphanenin vazgeçme nedeni.
 */
export class Guncelleyici {
  private readonly au = electronUpdater.autoUpdater;
  private dogrulanan: { surum: string; sha512: string } | null = null;
  /** Son indirmede ağdan gelen bayt sayısı. */
  private inen = 0;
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
    this.au.on('download-progress', (p) => {
      this.inen = p.transferred;
      if (this.dogrulanan) this.bildir({ durum: 'indiriliyor', surum: this.dogrulanan.surum, yuzde: Math.round(p.percent) });
    });
  }

  private async getir(yol: string): Promise<string> {
    const r = await net.fetch(`${this.sunucu}/indir/${yol}`, { cache: 'no-store' });
    if (!r.ok) throw new Error(`${yol} alınamadı (${r.status})`);
    return r.text();
  }

  /** Yeni ve imzası geçerli bir sürüm varsa onu döner. */
  private async yeniSurum(): Promise<{ surum: string; sha512: string } | null> {
    const sonuc = await this.au.checkForUpdates();
    if (!sonuc?.isUpdateAvailable) return null;
    const d = bildirimiDogrula(await this.getir('latest.yml'), await this.getir('latest.yml.imza'));
    // electron-updater'ın okuduğu bildirim ile imzalı bildirim aynı olmalı
    if (d.surum !== sonuc.updateInfo.version || d.sha512 !== sonuc.updateInfo.sha512)
      throw new Error('Güncelleme bildirimi imzalı olanla uyuşmuyor');
    return d;
  }

  /** İndirir ve indirilen dosyanın özetini imzalı bildirimle karşılaştırır. */
  private async indirVeDogrula(d: { surum: string; sha512: string }): Promise<void> {
    this.dogrulanan = d;
    this.inen = 0;
    const baslangic = Date.now();
    const dosyalar = await this.au.downloadUpdate();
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
   * denenir), bu bilgisayarda kurulamıyor. Son iki durumda `bilinen` görülen sürümü taşır.
   */
  async acilistaDenetle(): Promise<void> {
    this.bildir({ durum: 'denetleniyor' });
    let d: { surum: string; sha512: string } | null;
    try {
      d = await Promise.race([
        this.yeniSurum(),
        new Promise<null>((_, red) => setTimeout(() => red(new Error('zaman aşımı')), 15_000)),
      ]);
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
    try {
      await this.indirVeDogrula(d);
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
      if (!d) return 'guncel';
      this.bildir({ durum: 'indiriliyor', surum: d.surum, yuzde: 0 });
      await this.indirVeDogrula(d);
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
      if (!d) return false;
      await this.indirVeDogrula(d);
      this.bildir({ durum: 'hazir', surum: d.surum });
      return true;
    } catch (e) {
      this.gunluk(`arka plan güncellemesi: ${hataMetni(e)}`);
      this.bildir({ durum: 'hata', mesaj: hataMetni(e) });
      return false;
    }
  }
}
