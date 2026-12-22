import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import { createHash, createPrivateKey, sign } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { homedir, tmpdir } from 'node:os';
import { basename, join, resolve } from 'node:path';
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
 *
 * Güncelleme de burada sınanır: paket, yerelde sunulan bir "yeni sürümü" gerçekten bulur, indirir ve kurmaya
 * başlar. Kendini güncelleyemeyen bir sürüm yayınlanırsa geri dönüşü yoktur; kurulu her bilgisayara elle kurulum
 * gerekir (0.1.73 ve 0.1.74 böyle çıktı).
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

/** Paketlenmiş programı yeni, boş bir veri klasörüyle açar; `profil` verilirse o veri klasörüyle (yeniden açılış). */
async function paketiAc(sunucu: Sunucu, ortam: NodeJS.ProcessEnv = {}, secenekler: string[] = [], profil?: string): Promise<Paket> {
  const dizin = profil ?? (await mkdtemp(join(tmpdir(), 'kopru-paket-')));
  if (!profil) dizinler.push(dizin);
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

/*
 * Gerçek güncelleme denemesinin "yeni sürümü". Program yalnızca yayınlayanın gizli anahtarıyla imzalı bildirimi kabul
 * eder (src/main/imza.ts); bu yüzden deneme bildirimi de o anahtarla imzalanır (yayındaki gibi, deploy/imzala.mjs).
 * Bildirimin gösterdiği "kurulum dosyası" burada derlenen zararsız bir programdır: çalışınca yanına bir iz dosyası
 * yazar, başka bir şey yapmaz. İmzalı bildirim diske yazılmaz, bellekten sunulur; içindeki özet yalnızca o an
 * derlenen dosyayı tutar, başka bir dosyayla işe yaramaz.
 */
const ANAHTAR = process.env.SYDV_MESAJ_ANAHTAR ?? join(homedir(), '.sydv_mesaj', 'guncelleme_ozel.pem');
const DENEME_SURUMU = '999.0.0';
const DENEME_DOSYASI = 'Kopru-Guncelleme-Denemesi.exe';
const IZ_DOSYASI = 'kuruldu.txt';
const DENEME_KAYNAGI = `using System;
using System.IO;
static class DenemeKurulum {
  static int Main(string[] a) {
    File.WriteAllText(Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "${IZ_DOSYASI}"), string.Join(" ", a));
    return 0;
  }
}
`;

interface YeniSurum {
  adres: string;
  /** Programın bu sunucudan istediği yollar (hata ayıklamak için). */
  istekler: string[];
  kapat(): Promise<void>;
}

/**
 * Deneme kurulum dosyasını derler, bildirimini imzalar ve ikisini /indir/ altında sunar. `kademe`: bildirime kademeli
 * dağıtım yüzdesi yazılır (deploy/kademe.mjs'nin yazdığı satır). `kurulumYok`: kurulum dosyası sunulmaz (404).
 * `kurulumTakilir`: kurulum dosyasının başı gelir, sonra bağlantı kapanmadan veri kesilir.
 */
async function yeniSurumSun(dizin: string, secenek: { kademe?: number; kurulumYok?: boolean; kurulumTakilir?: boolean } = {}): Promise<YeniSurum> {
  const kaynak = join(dizin, 'Deneme.cs');
  const exe = join(dizin, DENEME_DOSYASI);
  await writeFile(kaynak, DENEME_KAYNAGI);
  // Windows'un parçası olan derleyici; güncelleme penceresi de bununla derlenir (guncelleme-penceresi/derle.bat).
  const csc = join(process.env.WINDIR ?? 'C:\\Windows', 'Microsoft.NET', 'Framework64', 'v4.0.30319', 'csc.exe');
  execFileSync(csc, ['/nologo', '/target:winexe', `/out:${exe}`, kaynak], { stdio: 'pipe' });
  const kurulum = await readFile(exe);
  const sha512 = createHash('sha512').update(kurulum).digest('base64');
  const yml =
    [
      `version: ${DENEME_SURUMU}`,
      'files:',
      `  - url: ${DENEME_DOSYASI}`,
      `    sha512: ${sha512}`,
      `    size: ${kurulum.length}`,
      `path: ${DENEME_DOSYASI}`,
      `sha512: ${sha512}`,
      `releaseDate: '${new Date().toISOString()}'`,
      ...(secenek.kademe === undefined ? [] : [`stagingPercentage: ${secenek.kademe}`]),
    ].join('\n') + '\n';
  const imza = sign(null, Buffer.from(yml, 'utf8'), createPrivateKey(await readFile(ANAHTAR))).toString('base64') + '\n';
  const dosyalar = new Map<string, string | Buffer>([
    ['/indir/latest.yml', yml],
    ['/indir/latest.yml.imza', imza],
    ...(secenek.kurulumYok ? [] : ([[`/indir/${DENEME_DOSYASI}`, kurulum]] as const)),
  ]);
  const istekler: string[] = [];
  const http = createServer((istek, yanit) => {
    const yol = decodeURIComponent(new URL(istek.url ?? '/', 'http://x').pathname);
    const govde = dosyalar.get(yol);
    istekler.push(`${yol} ${govde === undefined ? 404 : 200}`);
    if (govde === undefined) yanit.writeHead(404).end();
    else if (secenek.kurulumTakilir && govde === kurulum)
      yanit.writeHead(200, { 'content-length': kurulum.length }).write(kurulum.subarray(0, 1024));
    else yanit.writeHead(200, { 'content-length': Buffer.byteLength(govde) }).end(govde);
  });
  await new Promise<void>((coz) => http.listen(0, '127.0.0.1', coz));
  return {
    adres: `http://127.0.0.1:${(http.address() as AddressInfo).port}`,
    istekler,
    kapat: () =>
      new Promise((coz) => {
        http.closeAllConnections();
        http.close(() => coz());
      }),
  };
}

/** Deneme kurulum dosyasının bıraktığı iz: yolu ve içeriği (programın ona verdiği seçenekler). */
async function izBul(kok: string): Promise<{ yol: string; icerik: string } | null> {
  for (const g of await readdir(kok, { recursive: true }).catch(() => [] as string[]))
    if (basename(g) === IZ_DOSYASI) return { yol: join(kok, g), icerik: await readFile(join(kok, g), 'utf8') };
  return null;
}

const guncellemeDizinleri: string[] = [];
/**
 * Güncelleme denemesinden kalan süreçleri kapatır: program, kurulumdan önce "Köprü güncelleniyor" penceresini
 * (kopru-guncelleme.exe) indirme klasörüne kopyalayıp oradan açar. Yalnızca bu denemenin klasöründen çalışanlar
 * kapatılır (klasörün adı benzersizdir); kurulu Köprü'nün süreçlerine dokunulmaz.
 */
function denemeSurecleriniKapat(dizin: string) {
  ps(
    `Get-CimInstance Win32_Process | Where-Object { $_.ExecutablePath -and $_.ExecutablePath.Contains($env:AD) } | ` +
      `ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }`,
    { AD: basename(dizin) },
  );
}

/** Gerçek güncelleme denemesinin klasörleri: deneme sürümünün sunulduğu yer ve kütüphanenin indirme önbelleği. */
async function guncellemeOrtami(secenek: Parameters<typeof yeniSurumSun>[1] = {}) {
  // Anahtar yoksa test atlanmaz, kırılır: güncellemesi denenmemiş paket yayınlanmaz.
  expect(existsSync(ANAHTAR), `İmza anahtarı yok (${ANAHTAR}): gerçek güncelleme denenemedi`).toBe(true);
  const dizin = await mkdtemp(join(tmpdir(), 'kopru-paket-guncelleme-'));
  dizinler.push(dizin);
  guncellemeDizinleri.push(dizin);
  // Kütüphane indirdiğini %LOCALAPPDATA% altındaki önbelleğine koyar; kurulu Köprü'nün önbelleğine karışmasın.
  const yerel = join(dizin, 'yerel');
  await mkdir(yerel);
  const yeni = await yeniSurumSun(dizin, secenek);
  return { dizin, yerel, yeni, ortam: { SUNUCU_ADRESI: yeni.adres, LOCALAPPDATA: yerel } };
}

/** Program güncellemeyi kurmak için kendiliğinden kapandı mı (60 saniye içinde)? Açık kaldıysa kapatılır. */
async function kurmayaGiristi(p: Paket): Promise<boolean> {
  const sonuc = await Promise.race([p.cikis.then(() => true), bekle(60_000).then(() => false)]);
  if (!sonuc) await p.kapat();
  return sonuc;
}

/** Program açıldı: güncelleme ekranında beklemiyor, giriş ekranına geldi (deneme profili boştur). */
async function girisEkraniniBekle(p: Paket, sure = 30_000) {
  const adres = await p.adres;
  expect(adres, `Program açılmadan kapandı:\n${p.yazdiklari()}`).not.toBeNull();
  const t = await chromium.connectOverCDP(adres!);
  try {
    const baglam = t.contexts()[0]!;
    const ana = baglam.pages()[0] ?? (await baglam.waitForEvent('page'));
    // Deneme profili boştur: giriş ekranının ilk görünümü karşılamadır.
    await ana.locator('.karsilama').waitFor({ timeout: sure });
  } finally {
    await t.close();
  }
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
  for (const d of guncellemeDizinleri) denemeSurecleriniKapat(d);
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

  it('paket kendini güncelleyebilir: yeni sürümü bulur, imzasını doğrular, indirir ve kurulumu başlatır', async () => {
    // Yayınlanacak paketin kendisi gerçek bir güncellemeden geçirilir; gerçek olmayan tek şey kurulum dosyasıdır.
    const surum = (JSON.parse(await readFile(resolve(import.meta.dirname, '../package.json'), 'utf8')) as { version: string }).version;
    const { dizin, yerel, yeni, ortam } = await guncellemeOrtami();
    try {
      const p = await paketiAc(sunucu, ortam);
      const gunluk = () => readFile(join(p.dizin, 'hata.log'), 'utf8').catch(() => '');
      // Program güncellemeyi kurmak için kendiliğinden kapanır. Bildirimi kabul etmezse güncellemesiz açılır;
      // indiremez ya da doğrulayamazsa hata ekranında açık kalır.
      let sonuc: 'kapandı' | 'kuramadı' | 'açık kaldı' = 'açık kaldı';
      let kapandi = false;
      void p.cikis.then(() => (kapandi = true));
      for (const son = Date.now() + 60_000; Date.now() < son; await bekle(300)) {
        if (kapandi) sonuc = 'kapandı';
        else if (/güncelleme (kurulamadı|denetlenemedi)/.test(await gunluk())) sonuc = 'kuramadı';
        if (sonuc !== 'açık kaldı') break;
      }
      if (sonuc !== 'kapandı') await p.kapat();
      const yazilan = await gunluk();
      expect(sonuc, `Program güncellemeyi kuramadı.\nİstekler: ${yeni.istekler.join(', ')}\nGünlük:\n${yazilan}\n${p.yazdiklari()}`).toBe('kapandı');
      expect(yazilan).toContain(`güncelleme indirildi: ${DENEME_SURUMU}`);
      expect(yazilan).toContain(`güncelleme kuruluyor: ${surum} → ${DENEME_SURUMU}`);

      // Kurulum dosyası gerçekten çalıştırıldı: indirildiği klasöre izini bıraktı. O klasör, güncelleme ayar
      // dosyasındaki önbellek klasörüdür; program kurulumu sessiz ve "bitince yeniden aç" seçenekleriyle başlatır.
      let iz: Awaited<ReturnType<typeof izBul>> = null;
      for (const son = Date.now() + 15_000; !iz && Date.now() < son; await bekle(300)) iz = await izBul(yerel);
      expect(iz, `Kurulum dosyası çalıştırılmadı.\nGünlük:\n${yazilan}`).not.toBeNull();
      expect(iz!.yol).toContain('@sydvclient-updater');
      expect(iz!.icerik).toBe('--updated /S --force-run');
    } finally {
      denemeSurecleriniKapat(dizin);
      await yeni.kapat();
    }
  });

  it('kurulum iki kez sonuçsuz kalınca program eski sürümle açılır; güncellemeyi kendiliğinden kurmayı bırakır', async () => {
    // Deneme kurulum dosyası hiçbir şey kurmaz: her kurulum sonuçsuz kalır, program eski sürümde kalır (antivirüsün
    // sildiği ya da yarıda kalan kurulum gibi). Eskiden program her açılışta yeniden kurmayı dener ve kapanırdı.
    const { dizin, yeni, ortam } = await guncellemeOrtami();
    const profil = join(dizin, 'profil');
    await mkdir(profil);
    const gunluk = () => readFile(join(profil, 'hata.log'), 'utf8').catch(() => '');
    const kurulum = async () => ((await gunluk()).match(/güncelleme kuruluyor: /g) ?? []).length;
    try {
      for (const deneme of [1, 2]) {
        const p = await paketiAc(sunucu, ortam, [], profil);
        expect(await kurmayaGiristi(p), `${deneme}. açılışta kurulum denenmedi.\nGünlük:\n${await gunluk()}`).toBe(true);
        expect(await kurulum()).toBe(deneme);
        // "Köprü güncelleniyor" penceresi 90 saniye açık kalır; sonraki açılışın kopyalayacağı dosyayı kilitlemesin.
        denemeSurecleriniKapat(dizin);
      }
      const p = await paketiAc(sunucu, ortam, [], profil);
      await girisEkraniniBekle(p);
      const yazilan = await gunluk();
      expect(yazilan).toContain(`önceki güncelleme kurulamadı: ${DENEME_SURUMU} (2. deneme)`);
      expect(yazilan).toContain('güncelleme bu bilgisayarda kurulamıyor');
      expect(await kurulum()).toBe(2);
      const ayar = JSON.parse(await readFile(join(profil, 'ayarlar.json'), 'utf8')) as { guncelleme_denemesi?: unknown };
      expect(ayar.guncelleme_denemesi).toMatchObject({ surum: DENEME_SURUMU, sayi: 2 });
      await p.kapat();
    } finally {
      denemeSurecleriniKapat(dizin);
      await yeni.kapat();
    }
  });

  it('güncelleme indirilemezse program yine açılır: mesajlaşma güncellemeyi beklemez', async () => {
    // Bildirim var, kurulum dosyası indirilemiyor (ör. kurum ağı .exe indirmeyi engelliyor). Eskiden program
    // "güncelleme kurulamadı / tekrar dene" ekranında kalır, sunucuya hiç bağlanmazdı.
    const { yeni, ortam } = await guncellemeOrtami({ kurulumYok: true });
    try {
      const p = await paketiAc(sunucu, ortam);
      await girisEkraniniBekle(p);
      const yazilan = await readFile(join(p.dizin, 'hata.log'), 'utf8');
      expect(yazilan).toContain(`yeni sürüm bulundu: ${DENEME_SURUMU}`);
      expect(yazilan).toMatch(/güncelleme kurulamadı: /);
      expect(yazilan).not.toContain('güncelleme kuruluyor');
      await p.kapat();
    } finally {
      await yeni.kapat();
    }
  });

  it('güncelleme inerken takılırsa program yine açılır: hiç ilerlemeyen indirme kesilir', { timeout: 150_000 }, async () => {
    // Ağdaki süzgeç dosyanın başını geçirip gerisini tutuyor, bağlantıyı da kapatmıyor. Kütüphanenin süre sınırı
    // Electron'da çalışmaz; eskiden program güncelleme ekranında süresiz kalırdı.
    const { yeni, ortam } = await guncellemeOrtami({ kurulumTakilir: true });
    try {
      const p = await paketiAc(sunucu, ortam);
      await girisEkraniniBekle(p, 100_000);
      const yazilan = await readFile(join(p.dizin, 'hata.log'), 'utf8');
      expect(yazilan).toContain('güncelleme kurulamadı: indirme ilerlemiyor');
      expect(yazilan).not.toContain('güncelleme kuruluyor');
      expect(yeni.istekler).toContain(`/indir/${DENEME_DOSYASI} 200`);
      await p.kapat();
    } finally {
      await yeni.kapat();
    }
  });

  it('kademeli dağıtım: yüzde 0 iken (durdurulan dağıtım) program sürümü kurmaz, yüzde açılınca kurar', async () => {
    // Yüzde, imzalı bildirimin içindeki stagingPercentage satırıdır (deploy/surum-kademe.sh); uygulayan kütüphanedir.
    const durduruldu = await guncellemeOrtami({ kademe: 0 });
    try {
      const p = await paketiAc(sunucu, durduruldu.ortam);
      await girisEkraniniBekle(p);
      expect(durduruldu.yeni.istekler).toContain('/indir/latest.yml 200');
      expect(durduruldu.yeni.istekler.filter((i) => i.includes(DENEME_DOSYASI))).toEqual([]);
      expect(await readFile(join(p.dizin, 'hata.log'), 'utf8').catch(() => '')).not.toContain('yeni sürüm bulundu');
      await p.kapat();
    } finally {
      await durduruldu.yeni.kapat();
    }
    // Yüzde 100 yazılı bildirim de (betik bu satırı yazmaz, kaldırır) herkese açıktır.
    const acik = await guncellemeOrtami({ kademe: 100 });
    try {
      const p = await paketiAc(sunucu, acik.ortam);
      expect(await kurmayaGiristi(p), `Yüzde 100 iken program sürümü kurmadı.\nİstekler: ${acik.yeni.istekler.join(', ')}`).toBe(true);
    } finally {
      denemeSurecleriniKapat(acik.dizin);
      await acik.yeni.kapat();
    }
  });

  it('şifreleme kitaplığının yalnızca olağan ikilisi pakette: test ikilisi girmez', async () => {
    // libsignal'in Windows alt paketi olağan ikilinin yanında bir "testing" ikilisi de taşır; LIBSIGNAL_TESTING ortam
    // değişkeni olağanının yerine onu yükletir. Pakette bulunmaz (electron-builder.yml, files): program test sürümüyle
    // çalıştırılamaz, kurulum dosyası 14 MB büyümez. Olağan ikili yerinde olmalı: yoksa program hiç mesajlaşamaz.
    const kok = join(PAKET, 'resources', 'app.asar.unpacked', 'node_modules', '@signalapp', 'libsignal-client-win32');
    const ikililer = (await readdir(kok, { recursive: true })).filter((d) => d.endsWith('.node')).map((d) => d.replaceAll('\\', '/'));
    expect(ikililer).toContain('prebuilds/win32-x64/@signalapp+libsignal-client.node');
    expect(ikililer.filter((d) => d.includes('testing'))).toEqual([]);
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
    await ana.locator('.profil-ad', { hasText: 'Paket DENEME' }).waitFor();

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
