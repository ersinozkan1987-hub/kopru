// Pakete lisans metnini ve içindeki kitaplıkların bildirimlerini koyar (npm run paket içinde, paketlemeden sonra).
//
// Köprü, AGPL-3.0 lisanslı libsignal'i içerdiği için kendisi de AGPL-3.0 ile dağıtılır (depo kökündeki LICENSE,
// KAYNAK.md). Programı alan kişi lisansın metnini ve kaynağın nerede olduğunu programla birlikte alır: LISANS.txt.
// İçine giren öteki kitaplıkların lisansları da telif bildiriminin programla birlikte verilmesini ister:
// KITAPLIK-LISANSLARI.txt. Electron ve Chromium'unkileri electron-builder kendisi koyar (LICENSE.electron.txt,
// LICENSES.chromium.html).
//
// Hangi kitaplıklar: (1) package.json'daki "dependencies" ağacı: electron-builder app.asar'a bunları koyar;
// (2) kaynak kodun içe aktardığı öteki paketler ve onların bağımlılıkları: Vite bunları koda gömer (react, zod…).
// Liste elle tutulmaz; kaynağa yeni bir kitaplık girince buraya da girer. Paket testi (paket-test/) app.asar'daki
// her paketin bu dosyada anıldığını denetler.
const { existsSync, readdirSync, readFileSync, writeFileSync } = require('node:fs');
const { builtinModules } = require('node:module');
const { dirname, join } = require('node:path');

const ISTEMCI = join(__dirname, '..');
const KOK = join(ISTEMCI, '..');
const PAKET = join(ISTEMCI, 'release', 'win-unpacked');
const KILAVUZ = 'https://mesaj.ersinozkan.com/yardim/';
const CIZGI = '='.repeat(100);

/** npm paketi olmayan, kaynakla birlikte duran üçüncü taraf dosyalar. */
const VARLIKLAR = [
  {
    ad: 'Noto Color Emoji (yazı tipi)',
    lisans: 'OFL-1.1',
    adres: 'https://github.com/googlefonts/noto-emoji',
    dosya: join(ISTEMCI, 'src', 'renderer', 'src', 'yazi', 'noto-color-emoji-LISANS.txt'),
  },
];

const oku = (yol) => readFileSync(yol, 'utf8').replaceAll('\r\n', '\n');
const json = (yol) => JSON.parse(oku(yol));

/** `ad` paketinin package.json'ını, `nereden` klasöründen yukarı doğru node_modules'larda arar. */
function paketiBul(ad, nereden) {
  for (let d = nereden; ; d = dirname(d)) {
    const yol = join(d, 'node_modules', ad, 'package.json');
    if (existsSync(yol)) return yol;
    if (dirname(d) === d) return null;
  }
}

function lisansAdi(p) {
  if (typeof p.license === 'string') return p.license;
  if (p.license?.type) return p.license.type;
  if (Array.isArray(p.licenses)) return p.licenses.map((l) => l.type ?? l).join(' / ');
  throw new Error(`Lisansı belirtilmemiş kitaplık: ${p.name}@${p.version}`);
}

/** Paketi ve bağımlılıklarını `bulunan`a ekler. Kurulmamış isteğe bağlı paket (başka işletim sisteminin ikilisi) atlanır. */
function agaciGez(ad, nereden, bulunan, istegeBagli = false) {
  const yol = paketiBul(ad, nereden);
  if (!yol) {
    if (istegeBagli) return;
    throw new Error(`Kitaplık bulunamadı: ${ad} (${nereden})`);
  }
  const p = json(yol);
  const anahtar = `${p.name}@${p.version}`;
  if (bulunan.has(anahtar)) return;
  bulunan.set(anahtar, { ad: p.name, surum: p.version, lisans: lisansAdi(p), adres: adres(p), klasor: dirname(yol) });
  for (const alt of Object.keys(p.dependencies ?? {})) agaciGez(alt, dirname(yol), bulunan);
  for (const alt of Object.keys(p.optionalDependencies ?? {})) agaciGez(alt, dirname(yol), bulunan, true);
}

function adres(p) {
  const depo = typeof p.repository === 'string' ? p.repository : p.repository?.url;
  return (p.homepage ?? depo ?? '').replace(/^git\+/, '').replace(/\.git$/, '');
}

/** `kok/src` altındaki kaynağın içe aktardığı paket adları (Node'un kendi modülleri, Electron ve bu deponun paketleri dışında). */
function kaynaktakiPaketler(kok) {
  const adlar = new Set();
  const gez = (klasor) => {
    for (const g of readdirSync(klasor, { withFileTypes: true })) {
      const yol = join(klasor, g.name);
      if (g.isDirectory()) gez(yol);
      else if (/\.tsx?$/.test(g.name))
        // from 'x' · import 'x' · import('x') · require('x'); Buffer.from('…') gibi çağrılar sayılmaz.
        for (const [, ad] of oku(yol).matchAll(/(?:\bfrom\s+|\bimport\s+|\bimport\s*\(\s*|\brequire\s*\(\s*)['"]((?:@[^'"/\s]+\/)?[^'"./@\s][^'"/\s]*)/g))
          adlar.add(ad);
    }
  };
  gez(join(kok, 'src'));
  const bizim = (ad) => ad.startsWith('node:') || builtinModules.includes(ad) || ad === 'electron' || ad.startsWith('@sydv/');
  return [...adlar].filter((ad) => !bizim(ad));
}

/** Paketin kendi lisans ve bildirim dosyaları; libsignal'de yerel koda derlenen Rust kitaplıklarının listesi de. */
function bildirimDosyalari(klasor) {
  const kokte = readdirSync(klasor)
    .filter((ad) => /^(licen[sc]e|copying|notice)/i.test(ad))
    .sort()
    .map((ad) => join(klasor, ad));
  const ek = join(klasor, 'dist', 'acknowledgments.md');
  return existsSync(ek) ? [...kokte, ek] : kokte;
}

const surum = json(join(ISTEMCI, 'package.json')).version;
const agpl = oku(join(KOK, 'LICENSE'));

const kitapliklar = new Map();
for (const ad of Object.keys(json(join(ISTEMCI, 'package.json')).dependencies)) agaciGez(ad, ISTEMCI, kitapliklar);
for (const kok of [ISTEMCI, join(KOK, 'shared')]) for (const ad of kaynaktakiPaketler(kok)) agaciGez(ad, kok, kitapliklar);
const sirali = [...kitapliklar.values()].sort((a, b) => a.ad.localeCompare(b.ad, 'en'));

const lisans = `Köprü ${surum} (iç ad: SYDV Mesaj)
Copyright (C) 2026 Ersin Özkan

Köprü özgür yazılımdır: Free Software Foundation'ın yayımladığı GNU Affero Genel Kamu Lisansı'nın 3. sürümünün
(AGPL-3.0) koşullarıyla kullanabilir, inceleyebilir, değiştirebilir ve dağıtabilirsiniz.

Program yararlı olması umuduyla dağıtılır; ancak HİÇBİR GARANTİSİ YOKTUR: satılabilirlik ya da belirli bir amaca
uygunluk için örtülü garanti bile verilmez. Ayrıntılar aşağıdaki lisans metnindedir.

Kaynak kodu: ${KILAVUZ} sayfasında, indirme düğmesinin altındaki bağlantıda.
Programın içindeki öteki kitaplıkların lisansları: KITAPLIK-LISANSLARI.txt

Lisansın bağlayıcı metni İngilizcedir:

${CIZGI}

${agpl}`;

const bolumler = [];
for (const k of sirali) {
  const dosyalar = bildirimDosyalari(k.klasor);
  // Lisans dosyası koymayan paket: AGPL ise metni LISANS.txt'te; değilse yalnızca lisansın adı bilinir.
  const metin = dosyalar.length
    ? dosyalar.map((d) => oku(d).trim()).join('\n\n')
    : k.lisans.startsWith('AGPL-3.0')
      ? 'Lisans metni: LISANS.txt (GNU Affero General Public License, sürüm 3).'
      : `Paket lisans dosyası içermiyor; bildirdiği lisans: ${k.lisans}.`;
  bolumler.push({ baslik: `${k.ad} ${k.surum}`, lisans: k.lisans, adres: k.adres, metin });
}
for (const v of VARLIKLAR) bolumler.push({ baslik: v.ad, lisans: v.lisans, adres: v.adres, metin: oku(v.dosya).trim() });

const bildirimler = `KÖPRÜ'NÜN İÇİNDEKİ KİTAPLIKLAR

Köprü ${surum} aşağıdaki açık kaynak kitaplıkları ve yazı tiplerini içerir. Her birinin lisansı ve telif bildirimi
bu dosyadadır. Köprü'nün kendi lisansı LISANS.txt, Electron ve Chromium'unkiler LICENSE.electron.txt ile
LICENSES.chromium.html dosyalarındadır.

${bolumler.map((b) => `  ${b.baslik}  (${b.lisans})`).join('\n')}

${bolumler.map((b) => `${CIZGI}\n${b.baslik}  (${b.lisans})${b.adres ? `\n${b.adres}` : ''}\n${CIZGI}\n\n${b.metin}\n`).join('\n')}`;

// Not Defteri de doğru okusun diye UTF-8 işaretiyle ve Windows satır sonlarıyla yazılır.
const yaz = (ad, metin) => writeFileSync(join(PAKET, ad), '﻿' + metin.replaceAll('\n', '\r\n'));
yaz('LISANS.txt', lisans);
yaz('KITAPLIK-LISANSLARI.txt', bildirimler);
console.log(`lisans dosyaları yazıldı: ${bolumler.length} kitaplık`);
