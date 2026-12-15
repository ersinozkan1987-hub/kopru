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
