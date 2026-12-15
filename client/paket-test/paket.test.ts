import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { FuseV1Options, getCurrentFuseWire } from '@electron/fuses';
import { chromium, type Browser } from 'playwright-core';
import { NtExecutable, NtExecutableResource, Resource } from 'resedit';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { kayitOl, sunucuBaslat, type Sunucu } from '../program-test/yardimci';
import { tc } from '../test/tc';

/*
 * Paket testleri (npm run test:paket): yayınlanacak paketin kendisini sınar (release/win-unpacked; kurulum dosyası bu
 * klasörün sıkıştırılmışıdır). Program testleri derlenmiş kodu geliştirme Electron'uyla çalıştırır; paketlemenin
 * bozabileceği şeyleri (app.asar, sigortalar, yerel modülün yeri) göremez. Açılmayan bir paket yayınlanırsa kurulu
 * programlar onu kurar ve bir daha kendini güncelleyemez; bu yüzden paket, yayınlanmadan önce burada açılır.
 *
 * Paketlenmiş programın ana sürecine bağlanılamaz (--inspect sigortayla kapalı); pencereleri
 * --remote-debugging-port üzerinden sürülür. Program kendi veri klasörüyle ve bellekteki deneme sunucusuyla açılır;
 * bu bilgisayardaki gerçek Köprü profiline ve canlı sunucuya dokunmaz.
 */

const PAKET = resolve(import.meta.dirname, '../release/win-unpacked');
const EXE = join(PAKET, 'SYDV Mesaj.exe');
const ASAR = join(PAKET, 'resources', 'app.asar');

const bekle = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** app.asar'ın içindeki kitaplıkların adları. Arşiv açılmaz: dosya listesi başındaki JSON'dadır (uzunluğu 12. baytta). */
async function asardakiKitapliklar(): Promise<string[]> {
  type Klasor = { files?: Record<string, Klasor> };
  const arsiv = await readFile(ASAR);
  const kok = JSON.parse(arsiv.toString('utf8', 16, 16 + arsiv.readUInt32LE(12))) as Klasor;
  const adlar = new Set<string>();
  const gez = (paket: Klasor) => {
    for (const [ad, g] of Object.entries(paket.files?.node_modules?.files ?? {})) {
      if (ad.startsWith('.')) continue;
      const paketler: [string, Klasor][] = ad.startsWith('@') ? Object.entries(g.files ?? {}).map(([alt, a]) => [`${ad}/${alt}`, a]) : [[ad, g]];
      for (const [tamAd, icerik] of paketler) {
        adlar.add(tamAd);
        gez(icerik);
      }
    }
  };
  gez(kok);
  return [...adlar];
}

/*
 * Paketlenmiş program her açılışta kendini Windows başlangıcına yazar (index.ts, setLoginItemSettings). Test bunu
 * geri alır: yoksa bu bilgisayardaki kurulu Köprü yerine Windows açılışında derleme klasöründeki kopya başlardı.
 * Değer base64 ile taşınır: PowerShell çıktısının kod sayfası yoldaki Türkçe harfleri bozabilir.
 */
const RUN = 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Run';
const KAYIT = 'SYDV Mesaj';
const ps = (komut: string, ortam: NodeJS.ProcessEnv = {}) =>
  execFileSync('powershell', ['-NoProfile', '-NonInteractive', '-Command', komut], { env: { ...process.env, ...ortam }, encoding: 'utf8' }).trim();

function baslangicKaydi(): string | null {
  const b64 = ps(
    `$v = (Get-ItemProperty -Path '${RUN}' -Name '${KAYIT}' -ErrorAction SilentlyContinue).'${KAYIT}'; ` +
      `if ($null -ne $v) { [Convert]::ToBase64String([Text.Encoding]::Unicode.GetBytes($v)) }`,
  );
  return b64 ? Buffer.from(b64, 'base64').toString('utf16le') : null;
}

function baslangicKaydiniGeriYaz(deger: string | null) {
  if (baslangicKaydi() === deger) return;
  if (deger === null) ps(`Remove-ItemProperty -Path '${RUN}' -Name '${KAYIT}' -ErrorAction SilentlyContinue`);
  else
    ps(`Set-ItemProperty -Path '${RUN}' -Name '${KAYIT}' -Value ([Text.Encoding]::Unicode.GetString([Convert]::FromBase64String($env:DEGER)))`, {
      DEGER: Buffer.from(deger, 'utf16le').toString('base64'),
    });
}

interface Paket {
  /** Programın veri klasörü. */
  dizin: string;
  /** Pencerelere bağlanma adresi; program açılmadan kapanırsa null. */
  adres: Promise<string | null>;
  /** Programın çıkış kodu (kapanınca). */
  cikis: Promise<number | null>;
  /** Programın hata çıkışına yazdıkları. */
  yazdiklari(): string;
  kapat(): Promise<void>;
}

const aciklar = new Set<ChildProcess>();
const dizinler: string[] = [];

/** Paketlenmiş programı yeni, boş bir veri klasörüyle açar. */
async function paketiAc(sunucu: Sunucu, ortam: NodeJS.ProcessEnv = {}, secenekler: string[] = []): Promise<Paket> {
  const dizin = await mkdtemp(join(tmpdir(), 'kopru-paket-'));
  dizinler.push(dizin);
  // Bu oturumdan kalan ELECTRON_RUN_AS_NODE sonucu bulandırmasın: sınanacaksa test kendisi verir.
  const { ELECTRON_RUN_AS_NODE: _yok, ...temel } = process.env;
  const surec = spawn(EXE, [`--user-data-dir=${dizin}`, '--remote-debugging-port=0', '--mute-audio', ...secenekler], {
    env: { ...temel, SUNUCU_ADRESI: sunucu.adres, ...ortam },
    stdio: ['ignore', 'ignore', 'pipe'],
  });
  aciklar.add(surec);
  let yazilan = '';
  const cikis = new Promise<number | null>((coz) =>
    surec.once('exit', (kod) => {
      aciklar.delete(surec);
      coz(kod);
    }),
  );
  const adres = new Promise<string | null>((coz) => {
    surec.stderr.on('data', (d: Buffer) => {
      yazilan += d.toString();
      const m = /DevTools listening on (ws:\/\/\S+)/.exec(yazilan);
      if (m) coz(m[1]!);
    });
    void cikis.then(() => coz(null));
  });
  return {
    dizin,
    adres,
    cikis,
    yazdiklari: () => yazilan,
    kapat: async () => {
      surec.kill();
      await cikis;
    },
  };
}

let sunucu: Sunucu;
let oncekiKayit: string | null;
let tarayici: Browser | null = null;

beforeAll(async () => {
  if (!existsSync(EXE)) throw new Error(`Paket yok: ${EXE}. Önce client içinde "npm run dist" çalıştırın.`);
  oncekiKayit = baslangicKaydi();
  sunucu = await sunucuBaslat();
});

afterAll(async () => {
  await tarayici?.close().catch(() => {});
  for (const s of [...aciklar]) {
    s.kill();
    await new Promise((r) => s.once('exit', r));
  }
  baslangicKaydiniGeriYaz(oncekiKayit);
  for (const d of dizinler) await rm(d, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }).catch(() => {});
  await sunucu?.kapat();
});

describe('yayınlanacak paket', () => {
  it('sigortalar açık: program başka kod çalıştırmaya yöneltilemez, app.asar bütünlüğü denetlenir', async () => {
    // Sigorta telindeki değerler: '0' (48) kapalı, '1' (49) açık.
    const tel = await getCurrentFuseWire(EXE);
    expect({
      runAsNode: tel[FuseV1Options.RunAsNode],
      nodeOptions: tel[FuseV1Options.EnableNodeOptionsEnvironmentVariable],
      inspect: tel[FuseV1Options.EnableNodeCliInspectArguments],
      asarButunlugu: tel[FuseV1Options.EnableEmbeddedAsarIntegrityValidation],
      yalnizAsar: tel[FuseV1Options.OnlyLoadAppFromAsar],
    }).toEqual({ runAsNode: 48, nodeOptions: 48, inspect: 48, asarButunlugu: 49, yalnizAsar: 49 });
  });

  it('Windows programı "Köprü" adıyla gösterir (Görev Yöneticisi, Başlangıç uygulamaları)', async () => {
    // Exe'nin ve klasörlerin adı iç adla (SYDV Mesaj) kalır; yalnızca sürüm bilgisindeki görünen ad değişir.
    const kaynak = NtExecutableResource.from(NtExecutable.from(await readFile(EXE)));
    const [bilgi] = Resource.VersionInfo.fromEntries(kaynak.entries);
    const [dil] = bilgi!.getAllLanguagesForStringValues();
    expect(bilgi!.getStringValues(dil!)).toMatchObject({ FileDescription: 'Köprü', ProductName: 'Köprü' });
  });

  it('güncelleme ayar dosyası pakette: kurulu program yeni sürümü indirebilir', async () => {
    // electron-updater indirmeye başlarken resources/app-update.yml dosyasını okur; yoksa indirme "ENOENT" ile durur
    // ve kurulu program kendini güncelleyemez (0.1.73 ve 0.1.74 böyle yayınlandı). Önbellek klasörünün adı önceki
    // sürümlerdekiyle aynı kalır: değişirse program eski kurulum dosyasını bulamaz, güncellemenin tamamını indirir.
    const ayar = await readFile(join(PAKET, 'resources', 'app-update.yml'), 'utf8');
    expect(ayar.trim().split('\n')).toEqual([
      'provider: generic',
      'url: https://mesaj.ersinozkan.com/indir/',
      "updaterCacheDirName: '@sydvclient-updater'",
    ]);
  });

  it('lisans metni ve içindeki kitaplıkların bildirimleri programla birlikte gelir', async () => {
    const surum = (JSON.parse(await readFile(resolve(import.meta.dirname, '../package.json'), 'utf8')) as { version: string }).version;
    const lisans = await readFile(join(PAKET, 'LISANS.txt'), 'utf8');
    expect(lisans).toContain(`Köprü ${surum} `);
    expect(lisans).toContain('Copyright (C) 2026 Ersin Özkan');
    expect(lisans).toContain('GNU AFFERO GENERAL PUBLIC LICENSE');
    expect(lisans).toContain('https://mesaj.ersinozkan.com/yardim/');

    // Bildirim listesi elle tutulmaz (build/lisanslar.cjs); paketin içine gerçekten giren her kitaplık orada olmalı.
    const bildirimler = await readFile(join(PAKET, 'KITAPLIK-LISANSLARI.txt'), 'utf8');
    const pakette = await asardakiKitapliklar();
    expect(pakette).toContain('@signalapp/libsignal-client');
    const gomulu = ['react', 'react-dom', 'zod', '@fontsource-variable/inter'];
    const anilmayan = [...pakette, ...gomulu].filter((ad) => !bildirimler.includes(`\n  ${ad} `));
    expect(anilmayan).toEqual([]);
    expect(bildirimler).toContain('Noto Color Emoji');
    // libsignal'in yerel koduna derlenen Rust kitaplıklarının bildirimleri de (paketin kendi dökümü).
    expect(bildirimler).toContain('libsignal makes use of the following open source projects');
  });

  it('paketlenmiş program açılır, kayıt olunur ve ana ekrana gelinir', async () => {
    // Kapatılan kapılar denenerek açılır: sigortalar tutmasaydı program Node gibi çalışır (pencere açılmaz), ana süreç
    // hata ayıklayıcıya açılır ya da arayüz başka adresten yüklenirdi.
    const p = await paketiAc(sunucu, { ELECTRON_RUN_AS_NODE: '1', ELECTRON_RENDERER_URL: 'http://127.0.0.1:9/' }, ['--inspect=0']);
    const adres = await p.adres;
    expect(adres, `Program açılmadan kapandı:\n${p.yazdiklari()}`).not.toBeNull();
    tarayici = await chromium.connectOverCDP(adres!);
    const baglam = tarayici.contexts()[0]!;
    const ana = baglam.pages()[0] ?? (await baglam.waitForEvent('page'));
    // Pencere yeni açılmışken adresi henüz boş olabilir; yerleşmesi beklenir.
    await expect.poll(() => ana.url(), { timeout: 15_000 }).toMatch(/^file:.*app\.asar\/out\/renderer\/index\.html/);

    await kayitOl({ ana }, { tc: tc(1), ad: 'Paket', soyad: 'Deneme', kod: await sunucu.davet() });
    await ana.locator('.profil-ad', { hasText: 'Paket Deneme' }).waitFor();

    expect(p.yazdiklari()).not.toContain('Debugger listening');
    // Program verilen veri klasörünü kullandı (gerçek profili değil): günlüğü oradadır.
    expect(existsSync(join(p.dizin, 'hata.log'))).toBe(true);
    await tarayici.close();
    tarayici = null;
    await p.kapat();
  });

  it('app.asar değiştirilince program açılmaz', async () => {
    const asil = await readFile(ASAR);
    // Aynı uzunlukta, geçerli kod kalan tek harflik değişiklik: bütünlük denetimi olmasaydı program olağan açılırdı.
    const yer = asil.indexOf('tr.sydv.mesaj');
    expect(yer).toBeGreaterThan(0);
    const degismis = Buffer.from(asil);
    degismis.write('tr.sydv.mesaJ', yer);
    await writeFile(ASAR, degismis);
    try {
      const p = await paketiAc(sunucu);
      const sonuc = await Promise.race([p.cikis, bekle(20_000).then(() => 'açık kaldı' as const)]);
      if (sonuc === 'açık kaldı') await p.kapat();
      expect(sonuc, p.yazdiklari()).not.toBe('açık kaldı');
      expect(sonuc).not.toBe(0);
    } finally {
      await writeFile(ASAR, asil);
    }
  });
});
