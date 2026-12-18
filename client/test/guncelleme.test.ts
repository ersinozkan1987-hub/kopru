import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { GuncellemeDurumu } from '../src/ortak';

// Testte Electron yok: Guncelleyici'nin kullandığı parçalar taklit edilir (indirme, yüzde olayı, imza ve özet).
type Ilerleme = { percent: number; transferred: number };
type Yaz = (m: unknown) => void;
const au = vi.hoisted(() => {
  const o = {
    ilerleme: (_p: Ilerleme) => {},
    /** Guncelleyici'nin kütüphaneye verdiği günlük. */
    logger: null as { info: Yaz; warn: Yaz; error: Yaz } | null,
    setFeedURL: () => {},
    on: (ad: string, f: (p: Ilerleme) => void) => {
      if (ad === 'download-progress') o.ilerleme = f;
    },
    checkForUpdates: vi.fn(),
    downloadUpdate: vi.fn(),
    quitAndInstall: vi.fn(),
  };
  return o;
});
const ozet = vi.hoisted(() => ({ deger: '' }));
vi.mock('electron-updater', () => ({ default: { autoUpdater: au } }));
vi.mock('electron', () => ({
  app: { isPackaged: false, getVersion: () => '0.1.0' },
  net: { fetch: async () => ({ ok: true, text: async () => '' }) },
  BrowserWindow: {},
  screen: {},
}));
vi.mock('../src/main/imza', () => ({
  bildirimiDogrula: () => ({ surum: '0.2.0', sha512: 'imzali-ozet' }),
  dosyaOzeti: async () => ozet.deger,
}));

const { Guncelleyici } = await import('../src/main/guncelleme');

describe('arka planda güncelleme', () => {
  let durumlar: GuncellemeDurumu[];
  let gunlukler: string[];
  let g: InstanceType<typeof Guncelleyici>;
  beforeEach(() => {
    durumlar = [];
    gunlukler = [];
    ozet.deger = 'imzali-ozet';
    au.checkForUpdates.mockResolvedValue({ isUpdateAvailable: true, updateInfo: { version: '0.2.0', sha512: 'imzali-ozet' } });
    au.downloadUpdate.mockImplementation(async () => {
      au.ilerleme({ percent: 42, transferred: 2_822_291 });
      au.ilerleme({ percent: 100, transferred: 6_719_740 });
      return ['C:/indir/SYDV Mesaj Setup 0.2.0.exe'];
    });
    g = new Guncelleyici('https://ornek', (m) => gunlukler.push(m), (d) => durumlar.push(d), () => {});
  });

  it('indirme bitince "hazır" bildirilir; düğme yüzdede kalmaz', async () => {
    expect(await g.arkaPlandaDenetle()).toBe(true);
    expect(durumlar).toEqual([
      { durum: 'indiriliyor', surum: '0.2.0', yuzde: 42 },
      { durum: 'indiriliyor', surum: '0.2.0', yuzde: 100 },
      { durum: 'hazir', surum: '0.2.0' },
    ]);
    expect(g.hazir).toBe('0.2.0');
    expect(au.quitAndInstall).not.toHaveBeenCalled();
  });

  it('indirilen dosyanın özeti imzalı bildirimle tutmazsa "hata" bildirilir, kurulmaz', async () => {
    ozet.deger = 'baska-ozet';
    expect(await g.arkaPlandaDenetle()).toBe(false);
    expect(durumlar.at(-1)).toEqual({ durum: 'hata', mesaj: 'İndirilen güncelleme doğrulanamadı' });
    expect(g.hazir).toBeNull();
  });

  it('indirme yarıda kalırsa "hata" bildirilir', async () => {
    au.downloadUpdate.mockImplementation(async () => {
      au.ilerleme({ percent: 30, transferred: 2_015_922 });
      throw new Error('bağlantı koptu');
    });
    expect(await g.arkaPlandaDenetle()).toBe(false);
    expect(durumlar).toEqual([
      { durum: 'indiriliyor', surum: '0.2.0', yuzde: 30 },
      { durum: 'hata', mesaj: 'bağlantı koptu' },
    ]);
  });

  it('inen boyut günlüğe yazılır: yalnızca değişen parçaların indiği oradan okunur', async () => {
    await g.arkaPlandaDenetle();
    expect(gunlukler).toEqual([expect.stringMatching(/^güncelleme indirildi: 0\.2\.0 \(6\.4 MB, \d+\.\d sn\)$/)]);
  });

  it('kütüphane kurulum dosyasının tamamını indirmeye dönerse nedeni günlüğe geçer (yalnızca ilk satırı)', async () => {
    // Denetim sırasındaki hatayı çağıran zaten yazar; kütüphanenin bilgi satırları günlüğe alınmaz.
    au.logger!.error('Error: net::ERR_INTERNET_DISCONNECTED');
    au.downloadUpdate.mockImplementation(async () => {
      au.logger!.info('File has 331 changed blocks');
      au.logger!.error('Cannot download differentially, fallback to full download: Error: status 404\n    at ClientRequest');
      au.ilerleme({ percent: 100, transferred: 139_879_546 });
      return ['C:/indir/SYDV Mesaj Setup 0.2.0.exe'];
    });
    await g.arkaPlandaDenetle();
    expect(gunlukler).toEqual([
      'güncelleyici: Cannot download differentially, fallback to full download: Error: status 404',
      expect.stringMatching(/^güncelleme indirildi: 0\.2\.0 \(133\.4 MB, /),
    ]);
  });
});

const { dahaYeni, EN_COK_DENEME, kurulamiyor, sonrakiDeneme, sonucsuz } = await import('../src/main/kurulumDenemesi');

describe('kurulum denemesi kaydı', () => {
  it('sürümler sayı olarak karşılaştırılır', () => {
    expect(dahaYeni('0.1.10', '0.1.9')).toBe(true);
    expect(dahaYeni('0.2', '0.1.99')).toBe(true);
    expect(dahaYeni('0.1.9', '0.1.9')).toBe(false);
    expect(dahaYeni('0.1.9', '0.1.10')).toBe(false);
  });

  it('denenen sürüm çalışandan yeniyse deneme sonuçsuz kalmıştır; program o sürüme (ya da yenisine) geçtiyse değil', () => {
    const d = { surum: '0.2.0', sayi: 1, zaman: 0 };
    expect(sonucsuz(d, '0.1.0')).toBe(true);
    expect(sonucsuz(d, '0.2.0')).toBe(false);
    expect(sonucsuz(d, '0.2.1')).toBe(false);
    expect(sonucsuz(undefined, '0.1.0')).toBe(false);
  });

  it('art arda iki sonuçsuz denemeden sonra kendiliğinden kurulmaz; yeni sürüm sayacı sıfırlamaz, başarılı kurulum sıfırlar', () => {
    expect(EN_COK_DENEME).toBe(2);
    const ilk = sonrakiDeneme(undefined, '0.1.0', '0.2.0', 10);
    expect(ilk).toEqual({ surum: '0.2.0', sayi: 1, zaman: 10 });
    expect(kurulamiyor(ilk, '0.1.0')).toBe(false);
    // Engel bilgisayardadır, sürümde değil: arada yeni sürüm çıksa da ikinci sonuçsuz deneme sayılır.
    const ikinci = sonrakiDeneme(ilk, '0.1.0', '0.3.0', 20);
    expect(ikinci).toEqual({ surum: '0.3.0', sayi: 2, zaman: 20 });
    expect(kurulamiyor(ikinci, '0.1.0')).toBe(true);
    // Kurulum sonunda başarılı oldu (elle kurulum da olabilir): sayaç baştan başlar.
    expect(kurulamiyor(ikinci, '0.3.0')).toBe(false);
    expect(sonrakiDeneme(ikinci, '0.3.0', '0.4.0', 30)).toEqual({ surum: '0.4.0', sayi: 1, zaman: 30 });
  });
});

describe('güncelleme mesajlaşmanın önünde durmaz', () => {
  let durumlar: GuncellemeDurumu[];
  let gunlukler: string[];
  let yazilan: { surum: string; sayi: number }[];
  const kur = (deneme?: { surum: string; sayi: number; zaman: number }) =>
    new Guncelleyici(
      'https://ornek',
      (m) => gunlukler.push(m),
      (d) => durumlar.push(d),
      () => {},
      deneme,
      async (d) => void yazilan.push({ surum: d.surum, sayi: d.sayi }),
    );
  beforeEach(() => {
    durumlar = [];
    gunlukler = [];
    yazilan = [];
    ozet.deger = 'imzali-ozet';
    au.quitAndInstall.mockClear();
    au.checkForUpdates.mockResolvedValue({ isUpdateAvailable: true, updateInfo: { version: '0.2.0', sha512: 'imzali-ozet' } });
    au.downloadUpdate.mockReset();
    au.downloadUpdate.mockResolvedValue(['C:/indir/SYDV Mesaj Setup 0.2.0.exe']);
  });

  it('açılışta yeni sürüm kurulur; deneme kurulumdan önce yazılır', async () => {
    const g = kur();
    // Kurulum başlayınca program kapanacağı için açılış denetimi dönmez.
    void g.acilistaDenetle();
    await vi.waitFor(() => expect(au.quitAndInstall).toHaveBeenCalledWith(true, true));
    expect(yazilan).toEqual([{ surum: '0.2.0', sayi: 1 }]);
    expect(gunlukler).toContain('güncelleme kuruluyor: 0.1.0 → 0.2.0');
  });

  it('açılışta güncelleme indirilemezse program açılır: denetim döner, hata bildirilir, görülen sürüm bilinir', async () => {
    au.downloadUpdate.mockRejectedValue(new Error('bağlantı koptu'));
    const g = kur();
    await g.acilistaDenetle();
    expect(durumlar.at(-1)).toEqual({ durum: 'hata', mesaj: 'bağlantı koptu' });
    expect(gunlukler).toContain('güncelleme kurulamadı: bağlantı koptu');
    expect(g.bilinen).toBe('0.2.0');
    expect(au.quitAndInstall).not.toHaveBeenCalled();
    expect(yazilan).toEqual([]);
  });

  it('açılışta indirilen dosya doğrulanamazsa da program açılır, dosya kurulmaz', async () => {
    ozet.deger = 'baska-ozet';
    const g = kur();
    await g.acilistaDenetle();
    expect(durumlar.at(-1)).toEqual({ durum: 'hata', mesaj: 'İndirilen güncelleme doğrulanamadı' });
    expect(au.quitAndInstall).not.toHaveBeenCalled();
  });

  it('bir kez sonuçsuz kalan kurulum sonraki açılışta yeniden denenir', async () => {
    const g = kur({ surum: '0.2.0', sayi: 1, zaman: 0 });
    expect(g.kurulamiyor).toBe(false);
    void g.acilistaDenetle();
    await vi.waitFor(() => expect(au.quitAndInstall).toHaveBeenCalled());
    expect(yazilan).toEqual([{ surum: '0.2.0', sayi: 2 }]);
  });

  it('iki kez sonuçsuz kalan kurulum kendiliğinden denenmez: program açılır, indirmez; boşta ve çıkışta da kurmaz', async () => {
    const g = kur({ surum: '0.2.0', sayi: 2, zaman: 0 });
    expect(gunlukler).toEqual(['önceki güncelleme kurulamadı: 0.2.0 (2. deneme)']);
    expect(g.kurulamiyor).toBe(true);
    await g.acilistaDenetle();
    expect(g.bilinen).toBe('0.2.0');
    expect(await g.arkaPlandaDenetle()).toBe(false);
    expect(au.downloadUpdate).not.toHaveBeenCalled();
    expect(await g.kur()).toBe(false);
    expect(au.quitAndInstall).not.toHaveBeenCalled();
    expect(yazilan).toEqual([]);
  });

  it('kurulamayan sürümü kullanıcı isterse yeniden dener ("Yeniden dene")', async () => {
    const g = kur({ surum: '0.2.0', sayi: 2, zaman: 0 });
    expect(await g.simdiGuncelle()).toBe('kuruluyor');
    await vi.waitFor(() => expect(au.quitAndInstall).toHaveBeenCalledWith(true, true));
    expect(yazilan).toEqual([{ surum: '0.2.0', sayi: 3 }]);
  });

  it('kurulum başarılı olduysa eski kayıt engel olmaz (program denenen sürümde ya da yenisinde)', () => {
    // Çalışan sürüm 0.1.0 (taklit); 0.1.0 için iki deneme kaydı kalmış olsa da kurulmuş sayılır.
    expect(kur({ surum: '0.1.0', sayi: 2, zaman: 0 }).kurulamiyor).toBe(false);
    expect(gunlukler).toEqual([]);
  });

  it('kurulum iki kez art arda başlatılamaz (boşta denetimi dakikada bir çağırır)', async () => {
    const g = kur();
    await g.arkaPlandaDenetle();
    expect(await Promise.all([g.kur(), g.kur()])).toEqual([true, false]);
    await vi.waitFor(() => expect(au.quitAndInstall).toHaveBeenCalledTimes(1));
    expect(yazilan).toEqual([{ surum: '0.2.0', sayi: 1 }]);
  });
});
