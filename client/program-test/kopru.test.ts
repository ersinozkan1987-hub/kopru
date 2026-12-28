import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import type { Locator, Page } from 'playwright-core';
import type { Api } from '../src/ortak';
import { DUYURU_GECIKME_UST } from '../src/ortak';
import { sonraki } from '../src/hatirlatma';
import { tc } from '../test/tc';
import {
  deneGorseli,
  durumSec,
  grupSohbetiAc,
  hatirlatmaAcik,
  hatirlatmaPenceresi,
  ikinciBilgisayariEkle,
  kayitOl,
  kendiDurumu,
  kilidiAc,
  kilitEkrani,
  kisiDurumu,
  kisiSatiri,
  mesajYaz,
  pencereyiKapat,
  PIN,
  pinYaz,
  programAc,
  sohbetAc,
  sunucuBaslat,
  hataDurumu,
  temizle,
  type Program,
  type Sunucu,
} from './yardimci';

/*
 * İki kullanıcı, gerçek programlar: Ayşe ve Burak aynı deneme sunucusuna bağlıdır. Testler sırayla, aynı oturumda
 * çalışır (sonraki, öncekinin bıraktığı yerden sürer).
 *
 * `it.fails` ile yazılanlar BİLİNEN KUSURLARDIR: istenen davranışı anlatırlar ve bugün tutmadıkları için "başarısız
 * olması beklenen" test olarak geçerler. Kusur düzeltildiğinde test kırmızıya döner; o zaman `.fails` kaldırılır.
 */

let sunucu: Sunucu;
let ayse: Program;
let burak: Program;
let ayseninSohbeti: Page;
let burakinSohbeti: Page;
/** Ayşe ile Burak'ın programlarının sunucuya bağlandığı an (en geç). */
let baglandi = 0;

const AYSE = { tc: tc(1), ad: 'Ayşe', soyad: 'Deneme' };

beforeAll(async () => {
  sunucu = await sunucuBaslat();
  [ayse, burak] = await Promise.all([programAc(sunucu), programAc(sunucu)]);
  await kayitOl(ayse, { ...AYSE, kod: await sunucu.davet() });
  await kayitOl(burak, { tc: tc(2), ad: 'Burak', soyad: 'Deneme', kod: await sunucu.davet() });
  baglandi = Date.now();
});

// Kırılan testin o anki ekranları ve pencere metinleri kaydedilir; CI bunları yapıt olarak yükler (yardimci.ts → hataDurumu).
afterEach(async (ctx) => {
  if (ctx.task.result?.state === 'fail') await hataDurumu(ctx.task.name);
});

/**
 * Hazırlığı (beforeAll) kırılan bölümün de tanısı yazılır: afterEach yalnızca testlerden sonra çalışır, hazırlığı
 * kırılan bölümün testleri ise hiç başlamaz.
 */
const tanili = (ad: string, hazirlik: () => Promise<void>) => async () => {
  try {
    await hazirlik();
  } catch (e) {
    await hataDurumu(ad);
    throw e;
  }
};

afterAll(async () => {
  await temizle();
  await sunucu?.kapat();
});

/** Programın pencerelerinin ana sürece son bildirdiği "gönderilmemiş yazı var mı" (varken güncelleme kendiliğinden kurulmaz). */
async function taslakIzle(p: Program): Promise<() => Promise<boolean | undefined>> {
  type Izlenen = { __taslak: boolean[] };
  await p.app.evaluate(({ ipcMain }) => {
    const g = globalThis as unknown as Izlenen;
    g.__taslak = [];
    ipcMain.on('taslak', (_e, dolu: boolean) => void g.__taslak.push(dolu));
  });
  return () => p.app.evaluate(() => (globalThis as unknown as Izlenen).__taslak.at(-1));
}

/**
 * Yazan kişi yazmaya başlayınca okuyanın penceresinde "yazıyor" işareti çıkar ve mesaj az olsa da yazma alanının hemen
 * üstünde durur (mesaj kutusunun en altında; kutunun iç boşluğu 14 piksel). Yazılan metin gönderilmeden silinir.
 */
async function yaziyorIsaretiAltta(yazan: Page, okuyan: Page, isaret: '.yaziyor' | '.yaziyor-ad') {
  await yazan.locator('.yazma textarea').fill('Bakıyorum');
  const satir = okuyan.locator(isaret);
  await satir.waitFor();
  const [altta, ustte] = await satir.evaluate((e) => {
    const kutu = e.closest('.mesajlar')!;
    const r = e.getBoundingClientRect();
    return [kutu.getBoundingClientRect().bottom - r.bottom, r.top - [...kutu.querySelectorAll('.balon')].at(-1)!.getBoundingClientRect().bottom];
  });
  await deneGorseli(okuyan, `isaret${isaret.replace('.', '-')}`);
  expect(altta).toBeLessThan(20);
  // Mesajlar kutuyu doldurmuyor: işaretle son mesaj arasında boşluk var (yoksa denetim bir şey kanıtlamaz).
  expect(ustte).toBeGreaterThan(40);
  await yazan.locator('.yazma textarea').fill('');
}

describe('ayarlar', () => {
  it('Ayarlar başlıklı gruplarla açılır; bildirim sesi anahtarı kapatılıp açılır', async () => {
    await ayse.ana.getByRole('button', { name: 'Ayarlar', exact: true }).click();
    const panel = ayse.ana.getByRole('dialog', { name: 'Ayarlar' });
    await panel.waitFor();
    // Ayşe müdür ya da yönetici değil: "Yönetim" grubu görünmez.
    expect(await panel.getByRole('heading', { level: 3 }).allInnerTexts()).toEqual([
      'Hesabım',
      'Güvenlik ve bildirim',
      'Yardım ve hakkında',
      'Oturum ve hesap',
    ]);
    const ses = panel.getByRole('switch', { name: 'Bildirim sesi' });
    expect(await ses.getAttribute('aria-checked')).toBe('true');
    await ses.click();
    await expect.poll(() => ses.getAttribute('aria-checked')).toBe('false');
    await ses.click();
    await expect.poll(() => ses.getAttribute('aria-checked')).toBe('true');
    await ayse.ana.keyboard.press('Escape');
    await panel.waitFor({ state: 'detached' });
  });
});

describe('lisans bildirimi', () => {
  it('Ayarlar → Lisans ve kaynak kodu telif ve garanti notunu gösterir; kaynak bağlantısı kılavuzdaki yerini açar', async () => {
    // Bağlantı varsayılan tarayıcıyı açmasın: açılacak adres kaydedilir.
    type Acilan = { __acilan?: string };
    await ayse.app.evaluate(({ shell }) => {
      shell.openExternal = async (adres) => void ((globalThis as Acilan).__acilan = adres);
    });
    await ayse.ana.getByRole('button', { name: 'Ayarlar', exact: true }).click();
    await ayse.ana.getByRole('button', { name: 'Lisans ve kaynak kodu' }).click();
    const pencere = ayse.ana.getByRole('dialog', { name: 'Lisans ve kaynak kodu' });
    await pencere.waitFor();
    const metin = await pencere.innerText();
    expect(metin).toContain('© 2026 Ersin Özkan');
    expect(metin).toContain('AGPL-3.0');
    expect(metin).toContain('hiçbir garantisi yoktur');
    await pencere.getByRole('button', { name: 'Kaynak kodu', exact: true }).click();
    await expect.poll(() => ayse.app.evaluate(() => (globalThis as Acilan).__acilan)).toBe('https://mesaj.ersinozkan.com/yardim/#kaynak');
    await pencere.getByRole('button', { name: 'Kapat' }).click();
    await ayse.ana.keyboard.press('Escape');
    await ayse.ana.getByRole('dialog', { name: 'Ayarlar' }).waitFor({ state: 'detached' });
  });
});

/** Mesajın üzerindeki "İfade bırak" düğmesinden hazır ifadelerden birini seçer (`ifade`: düğmenin adı). */
async function ifadeBirak(s: Page, metin: string, ifade: string) {
  const satir = s.locator('.balon-satir', { hasText: metin }).last();
  await satir.hover();
  await satir.getByRole('button', { name: 'İfade bırak' }).click();
  await s.getByRole('menuitem', { name: ifade }).click();
}

/** Sayfanın penceresinin boyutu: [genişlik, yükseklik]. */
const pencereBoyutu = (p: Program, s: Page) =>
  p.app.evaluate(({ BrowserWindow }, adres) => BrowserWindow.getAllWindows().find((w) => w.webContents.getURL() === adres)?.getSize(), s.url());

describe('mesajlaşma', () => {
  it('kayıt olan kullanıcı ana ekranda kendi adını ve Çevrimiçi durumunu görür', async () => {
    await ayse.ana.locator('.profil-ad', { hasText: 'Ayşe DENEME' }).waitFor();
    await kendiDurumu(ayse, 'cevrimici');
  });

  it('yazılan mesaj karşı programa ulaşır, bildirimi çıkar, yanıtı geri gelir', async () => {
    ayseninSohbeti = await sohbetAc(ayse, 'Burak DENEME');
    await mesajYaz(ayseninSohbeti, 'Dosya hazır mı?');

    await kisiSatiri(burak, 'Ayşe DENEME').locator('.alt-yazi', { hasText: 'Dosya hazır mı?' }).waitFor();
    expect(await burak.bildirimler()).toEqual([{ baslik: expect.stringContaining('Ayşe DENEME'), metin: 'Dosya hazır mı?' }]);

    burakinSohbeti = await sohbetAc(burak, 'Ayşe DENEME');
    await burakinSohbeti.locator('.balon.gelen', { hasText: 'Dosya hazır mı?' }).waitFor();
    await yaziyorIsaretiAltta(burakinSohbeti, ayseninSohbeti, '.yaziyor');
    await mesajYaz(burakinSohbeti, 'Hazır, gönderiyorum');
    await ayseninSohbeti.locator('.balon.gelen', { hasText: 'Hazır, gönderiyorum' }).waitFor();
  });

  it('son mesajdan sonra bırakılan ifade iki tarafın listesinde de yazar', async () => {
    await ifadeBirak(ayseninSohbeti, 'Hazır, gönderiyorum', 'Teşekkürler');
    await kisiSatiri(ayse, 'Burak DENEME').locator('.alt-yazi', { hasText: 'Siz 🙏 bıraktınız: Hazır, gönderiyorum' }).waitFor();
    await kisiSatiri(burak, 'Ayşe DENEME').locator('.alt-yazi', { hasText: 'Ayşe 🙏 bıraktı: Hazır, gönderiyorum' }).waitFor();
    await deneGorseli(ayse.ana, 'liste-ifade-birakan');
    await deneGorseli(burak.ana, 'liste-ifade-alan');
    // Aynı ifadeye yeniden basmak onu kaldırır: satır son mesaja döner.
    await ifadeBirak(ayseninSohbeti, 'Hazır, gönderiyorum', 'Teşekkürler');
    await kisiSatiri(burak, 'Ayşe DENEME').locator('.alt-yazi', { hasText: 'Siz: Hazır, gönderiyorum' }).waitFor();
  });

  it('mesajdaki adres bağlantı olur: tıklanınca varsayılan tarayıcıda açılır, sohbet penceresi olduğu yerde kalır', async () => {
    // Testte tarayıcı açılmaz: ana süreçteki açma işlevi adresi kaydeder.
    type Acilanlar = { __acilan: string[] };
    await burak.app.evaluate(({ shell }) => {
      const g = globalThis as unknown as Acilanlar;
      g.__acilan = [];
      shell.openExternal = async (adres: string) => void g.__acilan.push(adres);
    });
    const adres = 'https://ornek.gov.tr/form?no=5';
    await mesajYaz(ayseninSohbeti, `Form burada: ${adres}. Bakar mısın?`);
    // Cümle sonundaki nokta bağlantıya girmez; yazanın kendi balonunda da bağlantıdır.
    await ayseninSohbeti.locator('.balon.giden a', { hasText: adres }).waitFor();
    const baglanti = burakinSohbeti.locator('.balon.gelen a');
    await baglanti.waitFor();
    expect(await baglanti.textContent()).toBe(adres);

    // İpucu, tıklanınca gidilecek siteyi yazar.
    expect(await baglanti.getAttribute('title')).toBe('Tarayıcıda aç: ornek.gov.tr');

    const pencereAdresi = burakinSohbeti.url();
    await baglanti.click();
    await expect.poll(() => burak.app.evaluate(() => (globalThis as unknown as Acilanlar).__acilan)).toEqual([adres]);
    expect(burakinSohbeti.url()).toBe(pencereAdresi);
    await burakinSohbeti.getByPlaceholder('Mesaj yazın…').waitFor();

    // Önüne ters yazdıran yön karakteri konan adres yine soldan sağa çizilir: başka bir adres gibi görünmez.
    await mesajYaz(ayseninSohbeti, 'Belge \u202ehttps://kotu.example/rt.vog');
    const ters = burakinSohbeti.locator('.balon.gelen a', { hasText: 'kotu.example' });
    await ters.waitFor();
    const [ilk, son] = await ters.evaluate((a) => {
      const yazi = document.createTreeWalker(a, NodeFilter.SHOW_TEXT).nextNode()!;
      return [0, yazi.textContent!.length - 1].map((i) => {
        const r = document.createRange();
        r.setStart(yazi, i);
        r.setEnd(yazi, i + 1);
        return r.getBoundingClientRect().left;
      });
    });
    expect(ilk).toBeLessThan(son!);
  });

  it('gönderilmemiş yazı ana sürece bildirilir, yazı gidince kalkar: o arada güncelleme kendiliğinden kurulmaz', async () => {
    const taslak = await taslakIzle(ayse);
    const kutu = ayseninSohbeti.getByPlaceholder('Mesaj yazın…');
    await kutu.fill('Yarım kalan');
    await expect.poll(taslak).toBe(true);
    await kutu.fill('');
    await expect.poll(taslak).toBe(false);
  });

  it('sohbet penceresi yatay açılır; kullanıcının verdiği boyut hatırlanır, sonraki sohbet penceresi de öyle açılır', async () => {
    const [genislik, yukseklik] = (await pencereBoyutu(ayse, ayseninSohbeti))!;
    expect(genislik).toBeGreaterThan(yukseklik!);
    // Kullanıcının pencere kenarını sürükleyip bırakması: Windows boyutlandırma bitince bir kez "resized" gönderir.
    await ayse.app.evaluate(({ BrowserWindow }, adres) => {
      const w = BrowserWindow.getAllWindows().find((p) => p.webContents.getURL() === adres)!;
      w.setSize(640, 560);
      w.emit('resized');
    }, ayseninSohbeti.url());
    await sohbetiKapat(ayse, ayseninSohbeti);
    ayseninSohbeti = await sohbetAc(ayse, 'Burak DENEME');
    expect(await pencereBoyutu(ayse, ayseninSohbeti)).toEqual([640, 560]);
    // Boyut ayar dosyasına da yazılır: program yeniden açılınca da kullanılır (bkz. "yeniden başlatma").
    await expect
      .poll(async () => JSON.parse(await readFile(join(ayse.dizin, 'ayarlar.json'), 'utf8')).sohbet_boyutu)
      .toEqual({ genislik: 640, yukseklik: 560 });
  });
});

/** Ana penceredeki "Okunmamış" bölümü: başlığı ve satırları. */
const okunmamisBolumu = (p: Program) => p.ana.locator('.grup-baslik.vurgulu').locator('..');
/** Sohbet penceresini × ile kapatır ve kapanmasını bekler. */
const sohbetiKapat = (p: Program, s: Page) => Promise.all([s.waitForEvent('close'), pencereyiKapat(p, s)]);
/** Görev çubuğunda yanıp sönmenin kaç kez başlatıldığı. */
const yananSayisi = async (p: Program) => (await p.yanipSonmeler()).filter((y) => y.ac).length;
const AYSEDEN = (metin: string) => ({ baslik: expect.stringContaining('Ayşe DENEME'), metin });

describe('yeni mesaj işaretleri', () => {
  it('program arkadayken gelen mesaj: bildirim çıkar, simge yanıp söner ve yanık kalır, sayı simgede ve başlıkta durur; sohbet "Okunmamış" bölümüne girer', async () => {
    // Burak'ın sohbet penceresi kapalı: gelen mesaj okunmamış kalır.
    await sohbetiKapat(burak, burakinSohbeti);
    const [onceBildirim, onceYanan] = [(await burak.bildirimler()).length, (await burak.yanipSonmeler()).length];
    await mesajYaz(ayseninSohbeti, 'Birinci');

    const bolum = okunmamisBolumu(burak);
    await bolum.locator('.satir.okunmamis', { hasText: 'Ayşe DENEME' }).locator('.alt-yazi', { hasText: 'Birinci' }).waitFor();
    expect(await bolum.locator('.grup-baslik .sayi').textContent()).toContain('1 sohbet · 1 mesaj');
    await expect.poll(() => burak.anaBaslik()).toBe('(1) Köprü');
    expect((await burak.rozetler()).at(-1)).toBe('1 okunmamış mesaj');
    expect((await burak.bildirimler()).slice(onceBildirim)).toEqual([AYSEDEN('Birinci')]);
    // Yanıp sönme başlar ve kendiliğinden durmaz: simge, pencereye dönülene ya da mesaj okunana kadar yanık kalır.
    // Sohbet penceresi kapanınca Windows ana pencereyi öne alabilir; o andan kalan "söndür" kaydı mesajdan öncedir,
    // sayılmaz: yanıp sönme başladıktan sonraki kayıtlara bakılır.
    const ana = burak.ana.url();
    const baslayali = async () => {
      const k = (await burak.yanipSonmeler()).slice(onceYanan).filter((y) => y.adres === ana);
      const ilk = k.findIndex((y) => y.ac);
      return ilk < 0 ? null : k.slice(ilk + 1);
    };
    expect(await baslayali()).toEqual([]);
    await new Promise((r) => setTimeout(r, 4000));
    expect(await baslayali()).toEqual([]);
    expect(await burak.anaBaslik()).toBe('(1) Köprü');
  });

  it('aynı sohbetin yeni bildirimi eskisinin yerine geçer; sohbet açılınca "Yeni mesajlar" çizgisi ilk okunmamışın üstünde durur, bildirim ve sayı kalkar, simge söner', async () => {
    await mesajYaz(ayseninSohbeti, 'İkinci');
    await expect.poll(async () => (await burak.bildirimler()).at(-1)).toEqual(AYSEDEN('2 yeni mesaj — İkinci'));
    expect(await burak.kapananBildirimler()).toContainEqual(AYSEDEN('Birinci'));
    expect(await burak.kapananBildirimler()).not.toContainEqual(AYSEDEN('2 yeni mesaj — İkinci'));
    await expect.poll(() => burak.anaBaslik()).toBe('(2) Köprü');
    expect((await burak.rozetler()).at(-1)).toBe('2 okunmamış mesaj');

    burakinSohbeti = await sohbetAc(burak, 'Ayşe DENEME');
    // Çizgi, okunmamış iki mesajın ilkinin hemen üstündedir.
    const cizgi = burakinSohbeti.locator('.yeni-cizgi');
    await cizgi.waitFor();
    expect(await cizgi.textContent()).toBe('Yeni mesajlar');
    expect(await cizgi.evaluate((e) => e.nextElementSibling?.textContent ?? '')).toContain('Birinci');
    // Sohbet okundu: bildirim bildirim alanından kalkar, sayı silinir, bölüm kaybolur.
    await expect.poll(() => burak.kapananBildirimler()).toContainEqual(AYSEDEN('2 yeni mesaj — İkinci'));
    await expect.poll(() => burak.anaBaslik()).toBe('Köprü');
    expect((await burak.rozetler()).at(-1)).toBe('');
    await burak.ana.locator('.grup-baslik.vurgulu').waitFor({ state: 'detached' });
    // Mesaj sohbet penceresinde okundu, ana pencereye dönülmedi: okunacak mesaj kalmadığı için ana pencerenin simgesi de söner.
    const ana = burak.ana.url();
    await expect.poll(async () => (await burak.yanipSonmeler()).filter((y) => y.adres === ana).at(-1)).toEqual({ adres: ana, ac: false });
  });

  it('ana pencere öndeyken gelen mesaj araya girmez: bildirim ve yanıp sönme yok, sohbet "Okunmamış" bölümünde görünür', async () => {
    await sohbetiKapat(burak, burakinSohbeti);
    await burak.ondeSay(burak.ana);
    try {
      const [onceBildirim, onceYanan] = [(await burak.bildirimler()).length, await yananSayisi(burak)];
      await mesajYaz(ayseninSohbeti, 'Üçüncü');
      await okunmamisBolumu(burak).locator('.satir', { hasText: 'Ayşe DENEME' }).locator('.alt-yazi', { hasText: 'Üçüncü' }).waitFor();
      await expect.poll(() => burak.anaBaslik()).toBe('(1) Köprü');
      // Bildirim, mesaj listeye girmeden önce karara bağlanır: satır göründüyse artık çıkmaz.
      expect((await burak.bildirimler()).length).toBe(onceBildirim);
      expect(await yananSayisi(burak)).toBe(onceYanan);
    } finally {
      await burak.ondeSay(null);
    }
  });

  it('Meşgul’de bildirim çıkmaz ama simge yine yanıp söner, yanık kalır ve sayı artar; ana pencere bildirimlerin kapalı olduğunu söyler', async () => {
    // Burak'ın sohbet penceresi hâlâ kapalı; önceki mesaj okunmadı.
    await durumSec(burak, 'mesgul');
    await burak.ana.locator('.bilgi-serit', { hasText: 'Meşgul: mesaj bildirimi ve ses kapalı' }).waitFor();
    const [onceBildirim, onceYanan] = [(await burak.bildirimler()).length, await yananSayisi(burak)];
    await mesajYaz(ayseninSohbeti, 'Dördüncü');
    await expect.poll(() => burak.anaBaslik()).toBe('(2) Köprü');
    expect(await yananSayisi(burak)).toBe(onceYanan + 1);
    expect((await burak.yanipSonmeler()).at(-1)).toEqual({ adres: burak.ana.url(), ac: true });
    expect((await burak.bildirimler()).length).toBe(onceBildirim);

    await durumSec(burak, 'cevrimici');
    await burak.ana.locator('.bilgi-serit').waitFor({ state: 'detached' });
    await kisiDurumu(ayse, 'Burak DENEME', 'cevrimici');
    burakinSohbeti = await sohbetAc(burak, 'Ayşe DENEME');
    await expect.poll(() => burak.anaBaslik()).toBe('Köprü');
  });

  it('yukarıda eski mesajlar okunurken gelen mesaj kullanıcıyı alta çekmez; "yeni mesaj" düğmesi sayar ve en alta indirir', async () => {
    // Mesaj kutusu kayacak kadar dolsun.
    for (let i = 1; i <= 12; i++) await mesajYaz(ayseninSohbeti, `Satır ${String(i).padStart(2, '0')}`);
    await burakinSohbeti.locator('.balon.gelen', { hasText: 'Satır 12' }).waitFor();
    const kutu = burakinSohbeti.locator('.mesajlar');
    const dugme = burakinSohbeti.locator('.asagi-dugme');
    expect(await dugme.count()).toBe(0);
    await kutu.evaluate((k) => void (k.scrollTop = 0));
    await mesajYaz(ayseninSohbeti, 'Aşağıda bir');
    await dugme.waitFor();
    expect(await dugme.textContent()).toBe('1 yeni mesaj');
    await mesajYaz(ayseninSohbeti, 'Aşağıda iki');
    await expect.poll(() => dugme.textContent()).toBe('2 yeni mesaj');
    expect(await kutu.evaluate((k) => k.scrollTop)).toBe(0);

    await dugme.click();
    await dugme.waitFor({ state: 'detached' });
    await expect.poll(() => kutu.evaluate((k) => k.scrollHeight - k.scrollTop - k.clientHeight)).toBeLessThan(2);
  });

  it('okunmayan mesaj için simge bir süre sonra bir kez daha yanıp söner; yalnızca bir kez, mesaj okununca zamanlayıcı da durur', async () => {
    // Kurulu programda 5 dakika olan süre bu programda 2 saniyedir.
    const hale = await programAc(sunucu, undefined, { SYDV_YANMA_SN: '2' });
    try {
      await kayitOl(hale, { tc: tc(7), ad: 'Hale', soyad: 'Deneme', kod: await sunucu.davet() });
      const ana = hale.ana.url();
      /** Ana pencerenin simgesiyle ilgili çağrılar: `true` yanıp sönmeyi başlatır, `false` söndürür. */
      const cagrilar = async () => (await hale.yanipSonmeler()).filter((y) => y.adres === ana).map((y) => y.ac);
      const yanma = async () => (await cagrilar()).filter(Boolean).length;
      const burakinki = await sohbetAc(burak, 'Hale DENEME');
      await mesajYaz(burakinki, 'Okunmayı bekleyen');
      await expect.poll(() => hale.anaBaslik()).toBe('(1) Köprü');
      // İlk yanıp sönme, ardından süre dolunca bir kez daha; sonra yinelenmez, simge yanık kalır.
      await expect.poll(yanma, { timeout: 6000 }).toBe(2);
      await new Promise((r) => setTimeout(r, 3000));
      expect(await yanma()).toBe(2);
      expect((await cagrilar()).at(-1)).toBe(true);

      // Yeni mesaj süreyi baştan başlatır; mesaj süre dolmadan okunursa simge söner ve yeniden yanmaz.
      await mesajYaz(burakinki, 'İkincisi');
      await expect.poll(yanma).toBe(3);
      const halenin = await sohbetAc(hale, 'Burak DENEME');
      await expect.poll(async () => (await cagrilar()).at(-1)).toBe(false);
      await new Promise((r) => setTimeout(r, 3000));
      expect(await yanma()).toBe(3);
      expect((await cagrilar()).at(-1)).toBe(false);
      await sohbetiKapat(hale, halenin);
      await sohbetiKapat(burak, burakinki);
    } finally {
      await hale.kapat();
    }
  });
});

describe('dosya gönderme', () => {
  /** Gerçek bir PNG (1×1 piksel): programın küçültüp önizlemesini çıkarabileceği en küçük fotoğraf. */
  const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
  let dizin: string;
  const gelenler = () => burakinSohbeti.locator('.balon-satir.gelen');

  beforeAll(async () => {
    dizin = await mkdtemp(join(tmpdir(), 'kopru-program-dosya-'));
    await writeFile(join(dizin, 'ev.png'), PNG);
    await writeFile(join(dizin, 'not.txt'), 'toplantı notu');
    await writeFile(join(dizin, 'fazla.txt'), 'gitmeyecek');
    // Dik fotoğraf (200×400, tek renk): programın kendi görüntü kitaplığıyla üretilir.
    const dik = await ayse.app.evaluate(({ nativeImage }) =>
      nativeImage
        .createFromBitmap(Buffer.alloc(200 * 400 * 4, 150), { width: 200, height: 400 })
        .toPNG()
        .toString('base64'),
    );
    for (const ad of ['dik.png', 'dik-2.png']) await writeFile(join(dizin, ad), Buffer.from(dik, 'base64'));
  });
  afterAll(() => rm(dizin, { recursive: true, force: true }));

  it('seçilen dosyalar hemen gitmez: yazma alanının üstünde bekler, çıkarılabilir; Gönder’e basınca dosyalar, ardından açıklama gider', async () => {
    const once = await gelenler().count();
    await ayseninSohbeti.locator('.yazma input[type=file]').setInputFiles(['ev.png', 'not.txt', 'fazla.txt'].map((ad) => join(dizin, ad)));
    const bekleyen = ayseninSohbeti.locator('.bekleyen');
    await bekleyen.locator('.bekleyen-ust b', { hasText: '3 dosya' }).waitFor();
    // Fotoğrafın küçük önizlemesi kartında görünür; istenmeyen dosya çıkarılır.
    await bekleyen.locator('.bekleyen-resim').waitFor();
    await bekleyen.getByRole('button', { name: 'fazla.txt dosyasını çıkar' }).click();
    await bekleyen.locator('.bekleyen-ust b', { hasText: '2 dosya' }).waitFor();
    // Gönder'e basılmadı: karşı tarafa hiçbir şey gitmedi, gönderenin penceresinde yeni balon yok.
    expect(await gelenler().count()).toBe(once);
    expect(await ayseninSohbeti.locator('.balon.giden .dosya-kart, .balon.giden .foto').count()).toBe(0);

    await ayseninSohbeti.getByPlaceholder('Mesaj yazın…').fill('Belgeler ekte');
    await ayseninSohbeti.getByRole('button', { name: 'Gönder', exact: true }).click();
    await bekleyen.waitFor({ state: 'detached' });
    await burakinSohbeti.locator('.balon.gelen', { hasText: 'Belgeler ekte' }).waitFor();
    // Sıra: fotoğraf (önizlemesiyle), dosya (adıyla), açıklama.
    expect(await gelenler().count()).toBe(once + 3);
    await gelenler().nth(once).locator('.foto img').waitFor();
    expect(await gelenler().nth(once + 1).locator('.dosya-ad').textContent()).toBe('not.txt');
    expect(await gelenler().nth(once + 2).locator('.metin').textContent()).toBe('Belgeler ekte');
    expect(await burakinSohbeti.locator('.balon', { hasText: 'fazla.txt' }).count()).toBe(0);
    // Yükleme bitti: gönderenin penceresinde ilerleme balonu kalmaz, dosyalar gerçek balonlarıyla durur.
    await ayseninSohbeti.locator('.balon.yukleme').waitFor({ state: 'detached' });
    await ayseninSohbeti.locator('.balon.giden .foto img').waitFor();
  });

  /** Burak'ın programının Windows'a açtırdığı dosyalar: testte görüntüleyici açılmaz, yollar kaydedilir. */
  type Acilanlar = { __acilanDosyalar: string[] };
  const acilanlar = () => burak.app.evaluate(() => (globalThis as unknown as Acilanlar).__acilanDosyalar);
  const varMi = (yol: string) =>
    stat(yol).then(
      () => true,
      () => false,
    );

  /** Burak'ın açık fotoğraf pencereleri (bir tane olmalı). */
  const fotoPencereleri = () => burak.app.windows().filter((s) => !s.isClosed() && s.url().includes('#/foto/'));
  const fotoAdi = (s: Page) => s.locator('.fg-bilgi b').textContent();

  it('fotoğrafa tıklayınca Köprü’nün ayrı fotoğraf penceresinde açılır: asıl resim bellekte çözülür, diske yazılmaz; yakınlaştırılır', async () => {
    await burak.app.evaluate(({ shell }) => {
      const g = globalThis as unknown as Acilanlar;
      g.__acilanDosyalar = [];
      shell.openPath = async (yol: string) => (g.__acilanDosyalar.push(yol), '');
    });
    const acilis = burak.app.waitForEvent('window');
    await burakinSohbeti.locator('.balon.gelen .foto').last().click();
    const foto = await acilis;
    const resim = foto.locator('.fg-alan img');
    await resim.waitFor();
    expect(await fotoAdi(foto)).toBe('ev.png');
    await expect.poll(() => resim.evaluate((r) => [(r as HTMLImageElement).naturalWidth, (r as HTMLImageElement).naturalHeight])).toEqual([1, 1]);
    // Fotoğraf diske yazılmadı; sohbet penceresi olduğu gibi duruyor.
    expect(await acilanlar()).toEqual([]);
    await burakinSohbeti.getByPlaceholder('Mesaj yazın…').waitFor();
    // Küçük fotoğraf büyütülmeden (%100) açılır; yakınlaştırılır, "sığdır" başa döndürür.
    const oran = foto.getByRole('button', { name: 'Pencereye sığdır' });
    expect(await oran.textContent()).toBe('%100');
    await foto.getByRole('button', { name: 'Yakınlaştır' }).click();
    expect(await oran.textContent()).toBe('%125');
    await oran.click();
    expect(await oran.textContent()).toBe('%100');
    // Fotoğraf pencereden ve mesajın menüsünden kaydedilir.
    await foto.getByRole('button', { name: 'Kaydet' }).waitFor();
    await burakinSohbeti.locator('.balon.gelen .foto').last().click({ button: 'right' });
    await burakinSohbeti.getByRole('menuitem', { name: 'Kaydet' }).waitFor();
    await burakinSohbeti.keyboard.press('Escape');
  });

  it('"Windows’ta aç" isteyince fotoğrafın kopyasını çıkarır; Köprü kilitlenince fotoğraf penceresi kapanır ve kopya silinir', async () => {
    const foto = fotoPencereleri()[0]!;
    await foto.getByRole('button', { name: 'Windows’ta aç' }).click();
    await expect.poll(acilanlar).toHaveLength(1);
    const yol = (await acilanlar())[0]!;
    expect(basename(yol)).toBe('ev.png');
    expect((await readFile(yol)).equals(PNG)).toBe(true);

    const kapanis = foto.waitForEvent('close');
    await burak.ekraniKilitle();
    await kapanis;
    await expect.poll(() => varMi(yol)).toBe(false);
    await kilidiAc(burak);
    expect(fotoPencereleri()).toHaveLength(0);
  });

  it('yapıştırılan ekran görüntüsü de bekler; tarihli bir adla, önizlemesiyle gider', async () => {
    const once = await gelenler().count();
    await ayseninSohbeti.getByPlaceholder('Mesaj yazın…').evaluate((kutu, b64) => {
      const pano = new DataTransfer();
      pano.items.add(new File([Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))], 'image.png', { type: 'image/png' }));
      kutu.dispatchEvent(new ClipboardEvent('paste', { clipboardData: pano, bubbles: true, cancelable: true }));
    }, PNG.toString('base64'));
    const bekleyen = ayseninSohbeti.locator('.bekleyen');
    await bekleyen.locator('.dosya-ad', { hasText: /^Ekran görüntüsü .+\.png$/ }).waitFor();
    expect(await gelenler().count()).toBe(once);
    // Yazı yokken de gönderilir.
    await ayseninSohbeti.getByRole('button', { name: 'Gönder', exact: true }).click();
    await bekleyen.waitFor({ state: 'detached' });
    await gelenler().nth(once).locator('.foto img').waitFor();
    // Fotoğraf penceresi: sohbetin fotoğrafları arasında ok tuşlarıyla gezilir; açıkken başka fotoğrafa tıklanınca
    // yeni pencere açılmaz, açık olan o fotoğrafa geçer; Esc kapatır.
    const acilis = burak.app.waitForEvent('window');
    await gelenler().nth(once).locator('.foto').click();
    const foto = await acilis;
    await foto.locator('.fg-alan img').waitFor();
    expect(await fotoAdi(foto)).toMatch(/^Ekran görüntüsü .+\.png$/);
    expect(await foto.locator('.fg-bilgi span').textContent()).toMatch(/ · 2 \/ 2$/);
    await foto.keyboard.press('ArrowLeft');
    await expect.poll(() => fotoAdi(foto)).toBe('ev.png');
    await foto.getByRole('button', { name: 'Sonraki fotoğraf' }).click();
    await expect.poll(() => fotoAdi(foto)).toMatch(/^Ekran görüntüsü/);
    await burakinSohbeti.locator('.balon.gelen .foto').first().click();
    await expect.poll(() => fotoAdi(foto)).toBe('ev.png');
    expect(fotoPencereleri()).toHaveLength(1);
    // Esc pencereyi kapatır; tuş komutu, sayfa o sırada kapandığı için hatayla dönebilir.
    await Promise.all([foto.waitForEvent('close'), foto.keyboard.press('Escape').catch(() => {})]);
    expect(fotoPencereleri()).toHaveLength(0);
  });

  it('Excel’den kopyalanan hücreler yazı olarak yapışır: panodaki resimleri dosya sayılmaz', async () => {
    const kutu = ayseninSohbeti.getByPlaceholder('Mesaj yazın…');
    const engellendi = await kutu.evaluate((k, b64) => {
      const pano = new DataTransfer();
      pano.setData('text/plain', 'Ahmet\t5\r\n');
      pano.items.add(new File([Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))], 'image.png', { type: 'image/png' }));
      return !k.dispatchEvent(new ClipboardEvent('paste', { clipboardData: pano, bubbles: true, cancelable: true }));
    }, PNG.toString('base64'));
    // Olağan yapıştırma (yazı) engellenmedi, resim bekleyenlere girmedi.
    expect(engellendi).toBe(false);
    expect(await ayseninSohbeti.locator('.bekleyen').count()).toBe(0);
    // Gerçek panoyla yalnızca CI'da: testi çalıştıranın kopyaladığı şey silinmesin.
    if (!process.env.CI) return;
    await ayse.app.evaluate(
      ({ clipboard, ClipboardItem }, b64) =>
        clipboard.write([
          new ClipboardItem({
            'text/plain': 'Ahmet\t5',
            'text/html': '<table><tr><td>Ahmet</td><td>5</td></tr></table>',
            'image/png': new Blob([Buffer.from(b64, 'base64')], { type: 'image/png' }),
          }),
        ]),
      PNG.toString('base64'),
    );
    await kutu.press('Control+V');
    await expect.poll(() => kutu.inputValue()).toBe('Ahmet\t5');
    expect(await ayseninSohbeti.locator('.bekleyen').count()).toBe(0);
    await kutu.fill('');
  });

  /** Dik fotoğrafları (200×400) gönderir. Önizlemeleri 120×240 çizilir: yüklenince balon, yüklenmeden önceki halinden uzundur. */
  const dikFotografGonder = async (adlar: string[]) => {
    await ayseninSohbeti.locator('.yazma input[type=file]').setInputFiles(adlar.map((ad) => join(dizin, ad)));
    await expect.poll(() => ayseninSohbeti.locator('.bekleyen .bekleyen-resim').count()).toBe(adlar.length);
    await ayseninSohbeti.getByRole('button', { name: 'Gönder', exact: true }).click();
    await ayseninSohbeti.locator('.bekleyen').waitFor({ state: 'detached' });
    await expect.poll(() => ayseninSohbeti.locator('.balon.yukleme').count()).toBe(0);
  };
  /** Burak'ın penceresindeki son `n` fotoğrafın önizlemesi yüklendi mi (balonlar son boyunu aldı mı)? */
  const onizlemelerYuklendi = (n: number) =>
    expect
      .poll(() => burakinSohbeti.locator('.balon.gelen .foto img').evaluateAll((r, n) => r.slice(-n).map((x) => x.clientHeight), n))
      .toEqual(Array(n).fill(240));
  const kutuyaGore = (secici: string) =>
    burakinSohbeti.locator(secici).evaluate((e) => Math.round(e.getBoundingClientRect().top - e.closest('.mesajlar')!.getBoundingClientRect().top));

  it('fotoğraflı sohbet açılınca en alttaki mesaj görünür: sonradan yüklenen önizleme alttaki mesajları görünümün dışına itmez', async () => {
    await dikFotografGonder(['dik.png']);
    await mesajYaz(ayseninSohbeti, 'Fotoğraftan sonra bir');
    await mesajYaz(ayseninSohbeti, 'Fotoğraftan sonra iki');
    await burakinSohbeti.locator('.balon.gelen', { hasText: 'Fotoğraftan sonra iki' }).waitFor();
    // İlk açılış mesajları okur (pencere arkadayken geldilerse); ikincisi okunmamışı olmayan sohbeti açar.
    for (let i = 0; i < 2; i++) {
      await sohbetiKapat(burak, burakinSohbeti);
      burakinSohbeti = await sohbetAc(burak, 'Ayşe DENEME');
      await expect.poll(() => burak.anaBaslik()).toBe('Köprü');
    }
    expect(await burakinSohbeti.locator('.yeni-cizgi').count()).toBe(0);
    await onizlemelerYuklendi(1);
    const kutu = burakinSohbeti.locator('.mesajlar');
    await expect.poll(() => kutu.evaluate((k) => k.scrollHeight - k.scrollTop - k.clientHeight)).toBeLessThan(2);
  });

  it('okunmamış fotoğraflarla açılan sohbette "Yeni mesajlar" çizgisi üstte kalır: önizlemeler yüklenince kutu ne olduğu yerde kalır ne en alta atlar', async () => {
    await sohbetiKapat(burak, burakinSohbeti);
    await dikFotografGonder(['dik.png', 'dik-2.png']);
    await expect.poll(() => burak.anaBaslik()).toBe('(2) Köprü');
    burakinSohbeti = await sohbetAc(burak, 'Ayşe DENEME');
    await burakinSohbeti.locator('.yeni-cizgi').waitFor();
    await onizlemelerYuklendi(2);
    // İki fotoğraf bir ekrana sığmaz: çizgi kutunun en üstündedir, okumaya ilk okunmamıştan başlanır.
    await expect.poll(() => kutuyaGore('.yeni-cizgi')).toBe(8);
    await burakinSohbeti.locator('.mesajlar').evaluate((k) => void (k.scrollTop = k.scrollHeight));
  });
});

describe('durum ve kilit', () => {
  it('elle seçilen durum karşı tarafın listesinde görünür', async () => {
    await kisiDurumu(burak, 'Ayşe DENEME', 'cevrimici');
    await durumSec(ayse, 'mesgul');
    await kisiDurumu(burak, 'Ayşe DENEME', 'mesgul');
    await durumSec(ayse, 'cevrimici');
    await kisiDurumu(burak, 'Ayşe DENEME', 'cevrimici');
  });

  it('ekran kilitlenince Dışarıda olur ve Köprü kilitlenir; PIN girilince Çevrimiçi döner', async () => {
    await ayse.ekraniKilitle();
    await kisiDurumu(burak, 'Ayşe DENEME', 'disarida');
    await kilidiAc(ayse);
    await kendiDurumu(ayse, 'cevrimici');
    await kisiDurumu(burak, 'Ayşe DENEME', 'cevrimici');
  });

  it('elle seçilmiş Meşgul durumuna ekran kilidi dokunmaz', async () => {
    await durumSec(ayse, 'mesgul');
    await kisiDurumu(burak, 'Ayşe DENEME', 'mesgul');
    await ayse.ekraniKilitle();
    await kilidiAc(ayse);
    await kendiDurumu(ayse, 'mesgul');
    await durumSec(ayse, 'cevrimici');
    await kisiDurumu(burak, 'Ayşe DENEME', 'cevrimici');
  });

  it('kilit ekranında PIN klavyeden yazılır: boş bir yere tıklanınca da, sayı tuş takımıyla (Num Lock kapalı) da; üstte pencere varken yazılmaz', async () => {
    await ayse.ekraniKilitle();
    const ekran = kilitEkrani(ayse);
    await ekran.waitFor();
    const dolu = ekran.locator('.pin-nokta.dolu');
    await deneGorseli(ayse.ana, 'kilit-klavye-hazir');
    // Pencere arkadayken Windows tuşları öteki programa verir: ekran bunu söyler, pencere öne gelince eski etikete döner.
    await ayse.ana.evaluate(() => window.dispatchEvent(new Event('blur')));
    await ekran.getByText('Yazmak için pencereye tıklayın').waitFor();
    await deneGorseli(ayse.ana, 'kilit-klavye-arkada');
    await ayse.ana.evaluate(() => window.dispatchEvent(new Event('focus')));
    await ekran.getByText('PIN’inizi girin').waitFor();
    // "PIN'imi unuttum" penceresi açıkken basılan rakam arkadaki PIN'e gitmez.
    await ekran.getByRole('button', { name: 'PIN’imi unuttum' }).click();
    const unuttum = ayse.ana.getByRole('alertdialog', { name: 'PIN’inizi mi unuttunuz?' });
    await unuttum.waitFor();
    await ayse.ana.keyboard.press('7');
    await unuttum.getByRole('button', { name: 'Vazgeç, PIN’i yeniden deneyeyim' }).click();
    await unuttum.waitFor({ state: 'detached' });
    expect(await dolu.count()).toBe(0);
    // Yuvarlaklara değil başlığa tıklanır: gizli PIN alanı odakta değildir, klavye yine PIN'e yazar.
    await ekran.getByRole('heading').first().click();
    expect(await ayse.ana.evaluate(() => document.activeElement === document.body)).toBe(true);
    await ayse.ana.keyboard.press(PIN[0]);
    await ayse.ana.keyboard.press('9');
    await ayse.ana.keyboard.press('Backspace');
    await expect.poll(() => dolu.count()).toBe(1);
    await ayse.ana.keyboard.press(PIN[1]);
    await expect.poll(() => dolu.count()).toBe(2);
    await deneGorseli(ayse.ana, 'kilit-klavye-yaziyor');
    // Num Lock kapalıyken sayı tuş takımı rakam yerine Clear, End, ok… gönderir; tuşun yeri (code) yine rakamdır.
    for (const r of PIN.slice(2))
      await ayse.ana.evaluate(
        (r) => document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Clear', code: `Numpad${r}`, bubbles: true, cancelable: true })),
        r,
      );
    await ayse.ana.getByPlaceholder('Kişi ya da vakıf ara').waitFor();
    await kendiDurumu(ayse, 'cevrimici');
  });

  // Klavyeye konan dosya ya da sıkışan tuş. Test yalnızca bir denemelik basar: bozulursa hesap silinmesin.
  it('kilit ekranında basılı kalan rakam tuşu tek rakam yazar, PIN hakkı harcamaz', async () => {
    await ayse.ekraniKilitle();
    const ekran = kilitEkrani(ayse);
    await ekran.waitFor();
    try {
      for (let i = 0; i < 4; i++) await ayse.ana.keyboard.down('1');
      await ekran.locator('.pin-gizli:enabled').waitFor();
      expect(await ekran.locator('.pin-nokta.dolu').count()).toBe(1);
    } finally {
      await ayse.ana.keyboard.up('1');
      await ekran.locator('.pin-gizli:enabled').waitFor();
      await ayse.ana.keyboard.press('Backspace');
      await kilidiAc(ayse);
    }
  });

  it('kilitliyken gelen mesajın bildirimi içeriği göstermez; PIN girilince mesaj okunur', async () => {
    const once = (await ayse.bildirimler()).length;
    await ayse.ekraniKilitle();
    await kilitEkrani(ayse).waitFor();
    await mesajYaz(burakinSohbeti, 'Gizli kalmalı');
    await expect.poll(async () => (await ayse.bildirimler()).length).toBeGreaterThan(once);
    expect(JSON.stringify((await ayse.bildirimler()).slice(once))).not.toContain('Gizli kalmalı');
    // Kilit ekranı kaç mesajın beklediğini yazar; kimden geldiğini ve metnini yazmaz. Sayı başlıkta da durur.
    const bekleyen = kilitEkrani(ayse).getByRole('list', { name: 'Bekleyenler' }).getByRole('listitem').filter({ hasText: 'yeni mesaj' });
    await bekleyen.waitFor();
    expect(await bekleyen.innerText()).toMatch(/^1\s+yeni mesaj$/);
    expect(await ayse.ana.locator('body').innerText()).not.toMatch(/Burak|Gizli/);
    expect(await ayse.anaBaslik()).toBe('(1) Köprü');
    await kilidiAc(ayse);
    await ayseninSohbeti.locator('.balon.gelen', { hasText: 'Gizli kalmalı' }).waitFor();
  });

  it('Köprü kilitlenince daha önce çıkmış mesaj bildirimleri kapatılır: mesajın metni bildirim alanında kalmaz', async () => {
    // Burak'ın sohbet penceresi kapalıyken gelen mesaj okunmamış kalır: bildirimi, metniyle, bildirim alanında durur.
    await sohbetiKapat(burak, burakinSohbeti);
    await mesajYaz(ayseninSohbeti, 'Kilitten önce');
    const acik = AYSEDEN('Kilitten önce');
    await expect.poll(() => burak.bildirimler()).toContainEqual(acik);
    expect(await burak.kapananBildirimler()).not.toContainEqual(acik);
    await burak.ekraniKilitle();
    await kilitEkrani(burak).waitFor();
    expect(await burak.kapananBildirimler()).toContainEqual(acik);
    await kilidiAc(burak);
    burakinSohbeti = await sohbetAc(burak, 'Ayşe DENEME');
    await kendiDurumu(burak, 'cevrimici');
    await kisiDurumu(ayse, 'Burak DENEME', 'cevrimici');
  });

  it('kilitliyken sayfadan gelen giriş isteği geri çevrilir: kilit PIN girilmeden açılmaz, yazışma okunamaz', async () => {
    await ayse.ekraniKilitle();
    await kilitEkrani(ayse).waitFor();
    // Giriş kanalı kilit denetiminden geçmez (giriş ekranı kilitsiz çalışır); hesabı olan programda çekirdek geri çevirir.
    // Eski sürümde bu istek kimliği yenisiyle değiştirip açık duran oturumu PIN'siz kullanılır kılıyordu.
    const giris = await ayse.ana.evaluate(
      ([tcNo, kod]) => (globalThis as unknown as { api: Api }).api.giris({ tc: tcNo, ad: 'Yabancı', soyad: 'Deneme', unvan: 'Büro Görevlisi', kod }),
      [tc(4711), await sunucu.davet()] as const,
    );
    expect(giris).toEqual({ ok: false, hata: 'Bu bilgisayarda zaten bir hesap var' });
    const okuma = await ayse.ana.evaluate(() => {
      const api = (globalThis as unknown as { api: Api }).api;
      return Promise.all([api.asama(), api.gecmis(1).then(() => 'okundu', (e: unknown) => String(e))]);
    });
    expect(okuma).toEqual(['kilitli', expect.stringContaining('Köprü kilitli')]);
    await kilidiAc(ayse);
    await ayseninSohbeti.locator('.balon.gelen', { hasText: 'Gizli kalmalı' }).waitFor();
  });
});

describe('hatırlatıcılar', () => {
  /** Sayfadan ana sürece, arayüzün yaptığı gibi hatırlatıcı kurar (zamanı birkaç saniye sonrasına). */
  const kur = (s: Page, baslik: string, ms: number) =>
    s.evaluate(([b, sure]) => (globalThis as unknown as { api: Api }).api.hatirlaticiKaydet({ baslik: b, onem: 'acil', baslangic: Date.now() + sure }), [baslik, ms] as const);
  /** Pencerenin yapmaya yetkisi olmayan bir çağrının sonucu. */
  const silmeyiDene = (s: Page) =>
    s.evaluate(() => (globalThis as unknown as { api: Api }).api.hatirlaticiSil(['yok']).then(() => 'yapıldı', (e: unknown) => String(e)));
  const zilDugmesi = () => burak.ana.getByRole('button', { name: 'Hatırlatıcılar', exact: true });
  const serit = () => burak.ana.locator('.okunmamis-serit', { hasText: 'hatırlatıcının zamanı geldi' });
  const hatirlaticiSayfalari = () => burak.app.windows().filter((s) => !s.isClosed() && s.url().endsWith('#/hatirlaticilar'));
  /** Zil düğmesiyle hatırlatıcıların penceresini açar (adresinden tanınır: o sırada uyarı penceresi de açılabilir). */
  async function pencereyiAc(): Promise<Page> {
    await zilDugmesi().click();
    await expect.poll(() => hatirlaticiSayfalari().length).toBe(1);
    const p = hatirlaticiSayfalari()[0]!;
    await p.getByRole('heading', { name: 'Tümü' }).waitFor();
    return p;
  }

  it('zamanı gelince bildirim çıkar ve uyarı penceresi açılır; pencere sayıya göre boylanır, iş kalmayınca kapanır', async () => {
    /** Uyarı penceresinin iç yüksekliği: bir hatırlatıcıda 120, ikide 224 (stil.css ile index.ts'in ortak ölçüsü). */
    const boy = () =>
      burak.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().endsWith('#/hatirlatma'))?.getContentSize()[1]);
    const once = (await burak.bildirimler()).length;
    await kur(burak.ana, 'Rapor gönder', 1500);
    const uyari = await hatirlatmaPenceresi(burak);
    await uyari.locator('.hatirlatma-kart', { hasText: 'Rapor gönder' }).waitFor();
    expect((await burak.bildirimler()).slice(once)).toEqual([{ baslik: 'Acil hatırlatıcı', metin: 'Rapor gönder' }]);
    expect(await boy()).toBe(120);
    await serit().waitFor();
    await zilDugmesi().locator('.rozet', { hasText: '1' }).waitFor();
    // Uyarı penceresi yalnız listeler, tamamlar ve erteler; silemez ve yenisini kuramaz.
    expect(await silmeyiDene(uyari)).toContain('Bu pencereden yapılamaz');

    // İkincisinin zamanı gelince aynı pencere büyür; bildirim yalnızca yeni geleni söyler (ilki zaten bildirildi).
    await kur(burak.ana, 'Evrak imzası', 1000);
    await uyari.locator('.hatirlatma-kart', { hasText: 'Evrak imzası' }).waitFor();
    await expect.poll(boy).toBe(224);
    expect((await burak.bildirimler()).slice(once + 1)).toEqual([{ baslik: 'Acil hatırlatıcı', metin: 'Evrak imzası' }]);
    await burak.ana.locator('.okunmamis-serit', { hasText: '2 hatırlatıcının zamanı geldi' }).waitFor();

    // En çok kullanılan iki erteleme tek tıktır; gerisi "Diğer…" kutusundadır.
    await uyari.locator('.hatirlatma-kart', { hasText: 'Rapor gönder' }).getByRole('button', { name: '1 saat ertele' }).click();
    await uyari.locator('.hatirlatma-kart', { hasText: 'Rapor gönder' }).waitFor({ state: 'detached' });
    await expect.poll(boy).toBe(120);
    const kapandi = uyari.waitForEvent('close');
    await uyari.locator('.hatirlatma-kart', { hasText: 'Evrak imzası' }).getByRole('button', { name: 'Tamamla' }).click();
    await kapandi;
    await serit().waitFor({ state: 'detached' });
  });

  it('uyarı penceresinde çift tıklama tek hatırlatıcıyı, tek tekrarını tamamlar: imlecin altına gelen sonrakine dokunmaz', async () => {
    const baslangic = Date.now() + 1000;
    await burak.ana.evaluate(async (an) => {
      const api = (globalThis as unknown as { api: Api }).api;
      await api.hatirlaticiKaydet({ baslik: 'Günlük iş', onem: 'acil', baslangic: an, tekrar: { t: 'gun', her: 1 } });
      await api.hatirlaticiKaydet({ baslik: 'İkinci iş', onem: 'acil', baslangic: an + 1 });
    }, baslangic);
    const kayit = (baslik: string) =>
      burak.ana.evaluate((b) => (globalThis as unknown as { api: Api }).api.hatirlaticilar().then((l) => l.find((h) => h.baslik === b)!), baslik);
    const uyari = await hatirlatmaPenceresi(burak);
    const kart = (baslik: string) => uyari.locator('.hatirlatma-kart', { hasText: baslik });
    await kart('İkinci iş').waitFor();
    const yer = (await kart('Günlük iş').getByRole('button', { name: 'Tamamla' }).boundingBox())!;
    const [x, y] = [yer.x + yer.width / 2, yer.y + yer.height / 2];
    await uyari.mouse.click(x, y);
    await kart('Günlük iş').waitFor({ state: 'detached' });
    // Çift tıklamanın ikincisi aynı yere gelir: orada artık ikinci hatırlatıcının düğmesi vardır.
    const altta = (await kart('İkinci iş').getByRole('button', { name: 'Tamamla' }).boundingBox())!;
    expect(y > altta.y && y < altta.y + altta.height).toBe(true);
    await uyari.mouse.down({ clickCount: 2 });
    await uyari.mouse.up({ clickCount: 2 });
    await uyari.waitForTimeout(300);
    expect((await kayit('İkinci iş')).tamamlandi).toBeUndefined();
    expect((await kayit('Günlük iş')).zaman).toBe(sonraki({ baslangic, tekrar: { t: 'gun', her: 1 } }, baslangic));

    // Ayrı bir tıklama onu da tamamlar.
    const kapandi = uyari.waitForEvent('close');
    await kart('İkinci iş').getByRole('button', { name: 'Tamamla' }).click();
    await kapandi;
    const idler = [(await kayit('Günlük iş')).id, (await kayit('İkinci iş')).id];
    await burak.ana.evaluate((l) => (globalThis as unknown as { api: Api }).api.hatirlaticiSil(l), idler);
  });

  it('sohbet penceresi hatırlatıcılara erişemez', async () => {
    expect(await silmeyiDene(burakinSohbeti)).toContain('Bu pencereden yapılamaz');
    const okuma = await burakinSohbeti.evaluate(() => (globalThis as unknown as { api: Api }).api.hatirlaticilar().then(() => 'okundu', (e: unknown) => String(e)));
    expect(okuma).toContain('Bu pencereden yapılamaz');
  });

  it('kendi penceresinde eklenir, tekrar kurulur, kendiliğinden kaydedilir; tamamlanan ayrı listeye geçer', async () => {
    const p = await pencereyiAc();
    const satir = (baslik: string) => p.locator('.hp-satir', { hasText: baslik });
    await satir('Rapor gönder').locator('.hp-satir-alt', { hasText: 'ertelendi' }).waitFor();
    // Açıkken zil yenisini açmaz, aynı pencereyi öne getirir.
    await zilDugmesi().click();
    expect(hatirlaticiSayfalari()).toHaveLength(1);
    // Pencere yalnız hatırlatıcılara erişir.
    const okuma = await p.evaluate(() => (globalThis as unknown as { api: Api }).api.gecmis(1).then(() => 'okundu', (e: unknown) => String(e)));
    expect(okuma).toContain('Bu pencereden yapılamaz');

    // "Yeni hatırlatıcı" penceresi: zaman seçilmeden eklenmez; hazır zaman seçilince eklenir ve yenisi seçilir.
    const yeniDugmesi = p.getByRole('button', { name: 'Yeni hatırlatıcı', exact: true });
    const yeni = p.getByRole('dialog', { name: 'Yeni hatırlatıcı' });
    const ekle = yeni.getByRole('button', { name: 'Hatırlatıcıyı ekle' });
    await yeniDugmesi.click();
    await yeni.getByLabel('Neyi hatırlatayım?').fill('Toplantı notları');
    expect(await ekle.isDisabled()).toBe(true);
    await yeni.getByRole('button', { name: 'Yarın 09:00', exact: true }).click();
    await ekle.click();
    await yeni.waitFor({ state: 'detached' });
    await p.getByRole('group', { name: 'Yarın', exact: true }).locator('.hp-satir', { hasText: 'Toplantı notları' }).waitFor();
    await p.locator('.hp-eklendi', { hasText: 'Eklendi.' }).waitFor();
    const baslik = p.getByRole('textbox', { name: 'Başlık', exact: true });
    await expect.poll(() => baslik.inputValue()).toBe('Toplantı notları');

    // Eklerken takvimden gün ve saat, "Diğer…"den tekrar (her ayın ilk cuması) ve önem birlikte seçilir.
    await yeniDugmesi.click();
    await yeni.getByLabel('Neyi hatırlatayım?').fill('Aylık rapor');
    await yeni.getByRole('button', { name: 'Takvimden seç…' }).click();
    const zaman = p.getByRole('dialog', { name: 'Ne zaman hatırlatayım?' });
    await zaman.getByRole('button', { name: 'Sonraki ay' }).click();
    await zaman.getByRole('group', { name: 'Gün' }).getByRole('button', { name: /^15 / }).click();
    await zaman.getByRole('button', { name: '10:00', exact: true }).click();
    await zaman.getByRole('button', { name: 'Tamam' }).click();
    await zaman.waitFor({ state: 'detached' });
    await yeni.getByRole('button', { name: 'Diğer…' }).click();
    const tekrar = p.getByRole('dialog', { name: 'Tekrar' });
    await tekrar.getByLabel('Özel…').check();
    await tekrar.getByRole('group', { name: 'Birim' }).getByRole('button', { name: 'ay', exact: true }).click();
    await tekrar.getByRole('button', { name: 'Haftanın günü', exact: true }).click();
    await tekrar.getByLabel('Kaçıncı').selectOption({ label: 'İlk' });
    await tekrar.getByLabel('Hangi gün').selectOption({ label: 'Cuma' });
    await tekrar.getByRole('status').getByText('Her ayın ilk cuması, 10:00').waitFor();
    await tekrar.getByRole('button', { name: 'Tamam' }).click();
    await tekrar.waitFor({ state: 'detached' });
    await yeni.getByRole('status').getByText('Her ayın ilk cuması, 10:00').waitFor();
    await yeni.getByRole('button', { name: 'Acil', exact: true }).click();
    await ekle.click();
    await yeni.waitFor({ state: 'detached' });
    await satir('Aylık rapor').locator('.hp-satir-alt', { hasText: 'Her ayın ilk cuması' }).waitFor();
    await satir('Aylık rapor').locator('.onem-yazi', { hasText: 'Acil' }).waitFor();
    await expect.poll(() => baslik.inputValue()).toBe('Aylık rapor');

    // Ayrıntıda not yazılınca ve önem değişince Kaydet beklenmez; kaydedilince başlıkta yazar.
    await p.getByRole('textbox', { name: 'Not', exact: true }).fill('Bütçe tablosunu ekle');
    await p.getByRole('group', { name: 'Önem', exact: true }).getByRole('button', { name: 'Önemli', exact: true }).click();
    await p.locator('.hp-kayit', { hasText: 'Kaydedildi' }).waitFor();
    await satir('Aylık rapor').locator('.onem-yazi', { hasText: 'Önemli' }).waitFor();
    const kayitli = () =>
      p.evaluate(() => (globalThis as unknown as { api: Api }).api.hatirlaticilar().then((l) => l.find((h) => h.baslik === 'Aylık rapor')));
    await expect.poll(async () => (await kayitli())?.not).toBe('Bütçe tablosunu ekle');
    expect((await kayitli())?.onem).toBe('onemli');

    await p.getByRole('checkbox', { name: 'Tamamlandı: Toplantı notları' }).click();
    await satir('Toplantı notları').waitFor({ state: 'detached' });
    await p.getByRole('navigation', { name: 'Listeler' }).getByRole('button', { name: /^Tamamlanan/ }).click();
    await p.locator('.hp-satir.tamam', { hasText: 'Toplantı notları' }).waitFor();
    await p.getByRole('button', { name: 'Tamamlananları temizle' }).click();
    await p.getByRole('alertdialog').getByRole('button', { name: 'Sil', exact: true }).click();
    await p.getByText('Tamamlanan hatırlatıcı yok.').waitFor();

    const kapandi = p.waitForEvent('close');
    await pencereyiKapat(burak, p);
    await kapandi;
  });

  it('kilitliyken içeriksiz bildirilir, pencere açılmaz; PIN girilince pencere açılır, tamamlanınca kapanır. Yarım yazılan hatırlatıcı durur', async () => {
    const taslak = await taslakIzle(burak);
    const liste = await pencereyiAc();
    const gorunur = () =>
      burak.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().endsWith('#/hatirlaticilar'))?.isVisible());
    // Yazı varken dışarı tıklamak pencereciği kapatmaz, Esc sorar.
    await liste.getByRole('button', { name: 'Yeni hatırlatıcı', exact: true }).click();
    const yeni = liste.getByRole('dialog', { name: 'Yeni hatırlatıcı' });
    await yeni.getByLabel('Neyi hatırlatayım?').fill('Yarım kalan iş');
    await expect.poll(taslak).toBe(true);
    await liste.mouse.click(5, 5);
    await liste.keyboard.press('Escape');
    const soru = liste.getByRole('alertdialog', { name: 'Yazdıklarınız silinsin mi?' });
    await deneGorseli(liste, 'hatirlatici-birak');
    await soru.getByRole('button', { name: 'Yazmaya dön' }).click();
    await soru.waitFor({ state: 'detached' });
    const once = (await burak.bildirimler()).length;
    await kur(burak.ana, 'Gizli iş', 3000);
    await burak.ekraniKilitle();
    await kilitEkrani(burak).waitFor();
    // Hatırlatıcıların penceresi kilitliyken görünmez.
    await expect.poll(gorunur).toBe(false);
    await expect.poll(async () => (await burak.bildirimler()).slice(once), { timeout: 15_000 }).toEqual([{ baslik: 'Hatırlatıcı', metin: 'Zamanı gelen hatırlatıcınız var' }]);
    expect(hatirlatmaAcik(burak)).toBe(false);

    await kilidiAc(burak);
    const uyari = await hatirlatmaPenceresi(burak);
    const kapandi = uyari.waitForEvent('close');
    await uyari.locator('.hatirlatma-kart', { hasText: 'Gizli iş' }).getByRole('button', { name: 'Tamamla' }).click();
    await kapandi;
    expect(hatirlatmaAcik(burak)).toBe(false);

    // Kilitlenmeden önce yazılan yerinde; liste, kilitliyken olanları gösterir.
    expect(await gorunur()).toBe(true);
    expect(await yeni.getByLabel('Neyi hatırlatayım?').inputValue()).toBe('Yarım kalan iş');
    await liste.keyboard.press('Escape');
    await soru.getByRole('button', { name: 'Sil', exact: true }).click();
    await yeni.waitFor({ state: 'detached' });
    await expect.poll(taslak).toBe(false);

    // Ayrıntıya yazılırken Köprü kilitlendiyse kilit açılınca kaydedilir.
    await liste.locator('.hp-satir-govde', { hasText: 'Aylık rapor' }).click();
    const not = liste.getByRole('textbox', { name: 'Not', exact: true });
    await not.fill('Kilitlenirken yazıldı');
    await burak.ekraniKilitle();
    await kilidiAc(burak);
    await expect
      .poll(() => burak.ana.evaluate(() => (globalThis as unknown as { api: Api }).api.hatirlaticilar().then((l) => l.find((h) => h.baslik === 'Aylık rapor')?.not)))
      .toBe('Kilitlenirken yazıldı');
    expect(await liste.locator('.kutu.hata').count()).toBe(0);
    const listeKapandi = liste.waitForEvent('close');
    await pencereyiKapat(burak, liste);
    await listeKapandi;
  });
});

describe('kişi ekleme', () => {
  /** Konusu yazılmayan çoklu sohbetin adı: açıldığı tarih ve saat. Sohbet açılınca başlığından okunur. */
  let COKLU = '';
  const uyeSayisi = (s: Page, n: number) => s.locator('.sohbet-ust .alt-yazi', { hasText: `Çoklu sohbet · ${n} üye` }).waitFor();
  /** Pencerecikte kişiyi arayıp seçer. */
  const kisiSec = async (pencerecik: Locator, adSoyad: string) => {
    await pencerecik.getByPlaceholder('Ad, ünvan ya da vakıf yazın').fill(adSoyad);
    await pencerecik.locator('button.satir', { hasText: adSoyad }).click();
  };
  let cem: Program;
  let ayseninCoklusu: Page;
  let ceminCoklusu: Page;
  /** Çoklu sohbetin penceresini × ile kapatınca çıkan soru. */
  const cikisSorusu = (s: Page) => s.getByRole('alertdialog', { name: 'Sohbetten çıkılsın mı?' });
  /** Pencereyi kapatır, soruyu onaylar: sohbetten çıkılır ve pencere kapanır. */
  const kapatipCik = async (p: Program, s: Page) => {
    await pencereyiKapat(p, s);
    await Promise.all([s.waitForEvent('close'), cikisSorusu(s).getByRole('button', { name: 'Sohbetten çık' }).click()]);
  };

  beforeAll(async () => {
    cem = await programAc(sunucu);
    await kayitOl(cem, { tc: tc(3), ad: 'Cem', soyad: 'Deneme', kod: await sunucu.davet() });
  });

  it('kişisel sohbette "Kişi ekle" çoklu sohbet açar; mesaj herkese ulaşır, kişisel sohbet olduğu gibi kalır', async () => {
    const pencere = ayse.app.waitForEvent('window');
    await ayseninSohbeti.getByRole('button', { name: 'Kişi ekle', exact: true }).click();
    const ekle = ayseninSohbeti.getByRole('dialog', { name: 'Kişi ekle' });
    await kisiSec(ekle, 'Cem DENEME');
    await ekle.getByRole('button', { name: 'Sohbeti aç' }).click();
    ayseninCoklusu = await pencere;
    COKLU = await ayseninCoklusu.locator('.profil-ad').innerText();
    expect(COKLU).toMatch(/^Sohbet · \d{1,2} \p{L}+ \d{2}:\d{2}$/u);
    await uyeSayisi(ayseninCoklusu, 3);
    await mesajYaz(ayseninCoklusu, 'Üçümüz bakalım');

    for (const p of [burak, cem]) await kisiSatiri(p, COKLU).locator('.alt-yazi', { hasText: 'Üçümüz bakalım' }).waitFor();
    // Art arda ikinci mesaj: grup görünümünde yazanın adı ikisinin başında bir kez durur (aşağıda Burak'ın penceresinde).
    await mesajYaz(ayseninCoklusu, 'İkinci mesaj');
    // Kişisel sohbet yerinde durur, çoklu sohbetin mesajı ona karışmaz.
    await ayseninSohbeti.locator('.balon.gelen', { hasText: 'Hazır, gönderiyorum' }).waitFor();
    expect(await ayseninSohbeti.locator('.balon', { hasText: 'Üçümüz bakalım' }).count()).toBe(0);
  });

  /** Çıkılan sohbetin listedeki satırı: soluk, üye sayısı yerine "çıktınız". */
  const cikilanSatir = (p: Program) => p.ana.locator('.satir.soluk', { hasText: COKLU }).filter({ hasText: 'Çoklu sohbet · çıktınız' });

  it('penceresini kapatan çoklu sohbetten çıkar, yazışma listede okunur kalır; kalan üye onu yeniden ekler', async () => {
    // İki mesaj da Cem'e ulaşmış olmalı: pencere açılınca ikisi birden okunur. İkincisi pencere açıkken gelseydi okunmamış
    // kalırdı (pencere önde sayılmaz); çıkılan sohbet yeniden açılınca "Yeni mesajlar" çizgisi araya girer, yazanın adı
    // çizgiden sonra yinelenir ve aşağıdaki tek ad beklentisi yavaş makinede tutmazdı.
    await kisiSatiri(cem, COKLU).locator('.alt-yazi', { hasText: 'İkinci mesaj' }).waitFor();
    ceminCoklusu = await grupSohbetiAc(cem, COKLU);
    await ceminCoklusu.locator('.balon.gelen', { hasText: 'Üçümüz bakalım' }).waitFor();
    await kapatipCik(cem, ceminCoklusu);
    await uyeSayisi(ayseninCoklusu, 2);

    // Çıkılan sohbet listeden düşmez: yazışma, yazanın adıyla okunur; yazma alanı yoktur.
    await cikilanSatir(cem).waitFor();
    const okunan = await grupSohbetiAc(cem, COKLU, true);
    await okunan.locator('.profil-ad', { hasText: COKLU }).waitFor();
    await okunan.locator('.balon.gelen', { hasText: 'Üçümüz bakalım' }).waitFor();
    await okunan.locator('.yazan', { hasText: 'Ayşe DENEME' }).waitFor();
    expect(await okunan.getByPlaceholder('Mesaj yazın…').count()).toBe(0);
    await pencereyiKapat(cem, okunan);

    // Sohbeti açan Ayşe'ydi; kişiyi Burak ekler.
    const burakinCoklusu = await grupSohbetiAc(burak, COKLU);
    // Grup mesajında yazanın adı ve ünvanı art arda mesajlarının başında bir kez durur. Herkes aynı vakıftan olduğu için
    // vakıf yazılmaz. Ada tıklayınca kişi kartı açılır.
    await burakinCoklusu.locator('.balon.gelen', { hasText: 'İkinci mesaj' }).waitFor();
    const yazan = burakinCoklusu.locator('.yazan');
    expect(await yazan.count()).toBe(1);
    expect(await yazan.locator('.yazan-yazi').textContent()).toBe('Ayşe DENEME · Büro Görevlisi');
    expect(await burakinCoklusu.locator('.balon-satir.gelen.grupta').count()).toBe(2);
    await yazan.click();
    const kart = burakinCoklusu.locator('.kisi-karti');
    await kart.waitFor();
    expect(await kart.locator('.kisi-karti-bilgi').innerText()).toMatch(/Ayşe DENEME[\s\S]*Büro Görevlisi[\s\S]*Deneme SYDV/);
    await kart.getByRole('button', { name: 'Mesaj yaz' }).waitFor();
    await burakinCoklusu.keyboard.press('Escape');
    await kart.waitFor({ state: 'detached' });
    await yaziyorIsaretiAltta(burakinCoklusu, ayseninCoklusu, '.yaziyor-ad');

    await burakinCoklusu.getByRole('button', { name: 'Kişi ekle', exact: true }).click();
    const ekle = burakinCoklusu.getByRole('dialog', { name: 'Kişi ekle' });
    await ekle.getByPlaceholder('Ad, ünvan ya da vakıf yazın').fill('Ayşe DENEME');
    await ekle.getByText('Aradığınız kişi zaten ekli.').waitFor();
    // Listeden seçmek tek başına eklemez: seçilen kişi düğmeyle onaylanır, o ana dek vazgeçilebilir.
    await kisiSec(ekle, 'Cem DENEME');
    await ekle.locator('.grup-secilen', { hasText: 'Cem DENEME' }).waitFor();
    await deneGorseli(burakinCoklusu, 'coklu-kisi-ekle');
    await ekle.getByRole('button', { name: 'Vazgeç' }).click();
    await ekle.waitFor({ state: 'detached' });
    await uyeSayisi(burakinCoklusu, 2);

    await burakinCoklusu.getByRole('button', { name: 'Kişi ekle', exact: true }).click();
    await kisiSec(ekle, 'Cem DENEME');
    await ekle.getByRole('button', { name: '1 kişiyi ekle' }).click();
    await ekle.waitFor({ state: 'detached' });
    await ayseninCoklusu.locator('.cip.bilgi', { hasText: 'Cem DENEME sohbete katıldı' }).waitFor();
    await uyeSayisi(ayseninCoklusu, 3);

    // Yeniden eklenen kişide aynı satır canlanır, sonraki mesajı alır.
    await cikilanSatir(cem).waitFor({ state: 'detached' });
    await mesajYaz(ayseninCoklusu, 'Cem geri geldi');
    await kisiSatiri(cem, COKLU).locator('.alt-yazi', { hasText: 'Cem geri geldi' }).waitFor();
  });

  it('çoklu sohbetin penceresi kapatılırken sorar; Vazgeç’e basan sohbette kalır. Kişisel sohbetin penceresi sormadan kapanır', async () => {
    ceminCoklusu = await grupSohbetiAc(cem, COKLU);
    await ceminCoklusu.locator('.balon.gelen', { hasText: 'Cem geri geldi' }).waitFor();
    await pencereyiKapat(cem, ceminCoklusu);
    await cikisSorusu(ceminCoklusu).waitFor();
    await deneGorseli(ceminCoklusu, 'coklu-kapat-sorusu');
    // Odak Vazgeç'tedir: Enter'a yanlışlıkla basan sohbetten çıkmaz.
    await ceminCoklusu.keyboard.press('Enter');
    await cikisSorusu(ceminCoklusu).waitFor({ state: 'detached' });
    await mesajYaz(ceminCoklusu, 'Hâlâ buradayım');
    await ayseninCoklusu.locator('.balon.gelen', { hasText: 'Hâlâ buradayım' }).waitFor();
    await uyeSayisi(ayseninCoklusu, 3);

    await sohbetiKapat(cem, await sohbetAc(cem, 'Ayşe DENEME'));
  });

  it('çıkılan sohbet kullanıcı silene dek listede durur; "Sohbeti sil" ile kalkar', async () => {
    await ifadeBirak(ceminCoklusu, 'Cem geri geldi', 'Beğen');
    await ayseninCoklusu.locator('.ifade-rozet').waitFor();
    await kapatipCik(cem, ceminCoklusu);
    await cikilanSatir(cem).waitFor();

    // Kalanlar ayrıldığını yazışmada görür; yazdıklarında ve ifadesinde adı yine durur.
    await uyeSayisi(ayseninCoklusu, 2);
    await ayseninCoklusu.locator('.cip.bilgi', { hasText: 'Cem DENEME sohbetten ayrıldı' }).last().waitFor();
    await ayseninCoklusu.locator('.yazan', { hasText: 'Cem DENEME' }).waitFor();
    await ayseninCoklusu.locator('.ifade-rozet').click();
    await ayseninCoklusu.locator('.ifade-kart', { hasText: 'Cem DENEME' }).waitFor();
    await deneGorseli(ayseninCoklusu, 'coklu-ayrilan');
    expect(await ayseninCoklusu.getByText('Eski üye').count()).toBe(0);

    // Çıkılan sohbette yalnızca açma ve silme vardır.
    await cikilanSatir(cem).click({ button: 'right' });
    const menu = cem.ana.getByRole('menu');
    expect(await menu.getByRole('menuitem').allTextContents()).toEqual(['Yazışmayı aç', 'Sohbeti sil']);
    await menu.getByRole('menuitem', { name: 'Sohbeti sil' }).click();
    await cem.ana.getByRole('alertdialog', { name: 'Sohbet silinsin mi?' }).getByRole('button', { name: 'Sohbeti sil' }).click();
    await kisiSatiri(cem, COKLU).waitFor({ state: 'detached' });
  });

  afterAll(() => cem?.kapat());
});

describe('duyurular', () => {
  let meral: Program;
  const panel = (p: Program) => p.ana.getByRole('dialog', { name: 'Duyurular', exact: true });
  const serit = (p: Program) => p.ana.locator('.okunmamis-serit', { hasText: 'yeni duyuru' });
  const zil = (p: Program) => p.ana.getByRole('button', { name: 'Duyurular', exact: true }).locator('.rozet');
  /** Listedeki duyuru: gelenlerde satır, gönderdiklerimde kart. */
  const kart = (p: Program, metin: string) => panel(p).locator('.duyuru-satir, .duyuru-giden', { hasText: metin });
  /** Programın sunucudan duyuru listesini kaç kez istediği (ana süreçte, ağ katmanında sayılır). */
  const listeIstegi = (p: Program) => p.app.evaluate(() => (globalThis as unknown as { __duyuruIstegi: number }).__duyuruIstegi);
  /** Müdür, açık duran panelinden duyuru yazar: metin, sonra gönderim adımı; yazınca "Gönderdiklerim"e döner. */
  const duyur = async (metin: string) => {
    await panel(meral).getByRole('button', { name: 'Yeni duyuru' }).click();
    await panel(meral).getByPlaceholder('Duyuru metni').fill(metin);
    await panel(meral).getByRole('button', { name: 'İleri: Gönderim' }).click();
    await panel(meral).getByRole('button', { name: 'Duyur', exact: true }).click();
    await kart(meral, metin).waitFor();
  };
  const kaldir = async (metin: string) => {
    await kart(meral, metin).getByRole('button', { name: 'Duyuru işlemleri' }).click();
    await meral.ana.getByRole('menuitem', { name: 'Kaldır', exact: true }).click();
    await meral.ana.getByRole('alertdialog', { name: 'Duyuru kaldırılsın mı?' }).getByRole('button', { name: 'Kaldır', exact: true }).click();
    await kart(meral, metin).waitFor({ state: 'detached' });
  };

  beforeAll(async () => {
    meral = await programAc(sunucu);
    await kayitOl(meral, { tc: tc(4), ad: 'Meral', soyad: 'Müdür', kod: await sunucu.davet(true) });
    await meral.ana.getByRole('button', { name: 'Duyurular', exact: true }).click();
    await panel(meral).waitFor();
    // Program bağlandıktan sonra listeyi rastgele bir gecikmeyle bir kez daha ister; sayım o istek geçtikten sonra başlar.
    await new Promise((r) => setTimeout(r, Math.max(0, baglandi + DUYURU_GECIKME_UST + 500 - Date.now())));
    for (const p of [ayse, burak])
      await p.app.evaluate(({ session }) => {
        const g = globalThis as unknown as { __duyuruIstegi: number };
        g.__duyuruIstegi = 0;
        session.defaultSession.webRequest.onBeforeRequest({ urls: ['*://*/api/duyurular'] }, (_ayrinti, devam) => (g.__duyuruIstegi++, devam({})));
      });
  });

  it('yarım kalan duyuru yazma ekranından çıkılınca da durur ve ana sürece bildirilir', async () => {
    const taslak = await taslakIzle(meral);
    await panel(meral).getByRole('button', { name: 'Yeni duyuru' }).click();
    await panel(meral).getByPlaceholder('Duyuru metni').fill('Yarım');
    await panel(meral).getByText('Taslak, Köprü kapanana kadar saklanır').waitFor();
    await panel(meral).locator('.duyuru-geri').click();
    await panel(meral).getByRole('button', { name: 'Taslağa dön' }).first().click();
    expect(await taslak()).toBe(true);
    await panel(meral).getByPlaceholder('Duyuru metni').fill('');
    await expect.poll(taslak).toBe(false);
    await panel(meral).locator('.duyuru-geri').click();
  });

  it('panel kapalıyken gelen duyuru zili ve şeridi artırır, bildirimi çıkar; program listeyi sunucudan istemez', async () => {
    const once = (await burak.bildirimler()).length;
    await duyur('Yarın 10:00’da toplantı');
    for (const p of [ayse, burak]) {
      await serit(p).filter({ hasText: '1 yeni duyuru' }).waitFor();
      await zil(p).filter({ hasText: '1' }).waitFor();
    }
    expect((await burak.bildirimler()).slice(once)).toEqual([{ baslik: 'Duyuru: Meral MÜDÜR', metin: 'Yarın 10:00’da toplantı' }]);
    // İstek gidecek olsaydı şeritle aynı anda giderdi; yine de kısa bir süre beklenir.
    await new Promise((r) => setTimeout(r, 500));
    expect([await listeIstegi(ayse), await listeIstegi(burak)]).toEqual([0, 0]);
  });

  it('panel açılınca liste alınır; duyuru açılınca okunur, zil ve şerit söner', async () => {
    await serit(burak).click();
    await kart(burak, 'Yarın 10:00’da toplantı').waitFor();
    expect(await listeIstegi(burak)).toBeGreaterThan(0);
    // Paneli açmak okundu saymaz: duyuru açılınca okunur.
    await zil(burak).filter({ hasText: '1' }).waitFor();
    await kart(burak, 'Yarın 10:00’da toplantı').click();
    await panel(burak).getByRole('button', { name: 'Duyurular', exact: true }).waitFor();
    await serit(burak).waitFor({ state: 'detached' });
    await zil(burak).waitFor({ state: 'detached' });
    // Esc önce listeye döndürür, sonra paneli kapatır.
    await burak.ana.keyboard.press('Escape');
    await kart(burak, 'Yarın 10:00’da toplantı').waitFor();
    await burak.ana.keyboard.press('Escape');
    await panel(burak).waitFor({ state: 'detached' });
  });

  it('panel kapalıyken kaldırılan duyuru okunmamışlardan düşer; liste yine istenmez', async () => {
    const once = await listeIstegi(burak);
    await duyur('Öğleden sonra eğitim var');
    // Ayşe panelini hiç açmadı: ikisi de okunmamış. Burak ilkini okudu.
    await serit(ayse).filter({ hasText: '2 yeni duyuru' }).waitFor();
    await serit(burak).filter({ hasText: '1 yeni duyuru' }).waitFor();
    await kaldir('Öğleden sonra eğitim var');
    await serit(ayse).filter({ hasText: '1 yeni duyuru' }).waitFor();
    await serit(burak).waitFor({ state: 'detached' });
    await kaldir('Yarın 10:00’da toplantı');
    await serit(ayse).waitFor({ state: 'detached' });
    await zil(ayse).waitFor({ state: 'detached' });
    expect([await listeIstegi(ayse), await listeIstegi(burak)]).toEqual([0, once]);
  });

  afterAll(() => meral?.kapat());
});

describe('kodsuz başvuru', () => {
  let deniz: Program;

  // DENEME vakfının müdürü var: Meral, 'duyurular' bölümünde müdür davetiyle katıldı.
  it('davet kodu olmayan kişi yolunu seçer, vakfına başvurur ve başvurusunun hangi aşamada olduğunu görür', async () => {
    deniz = await programAc(sunucu);
    const s = deniz.ana;
    await s.getByRole('button', { name: 'Başlayalım' }).click();
    await s.getByPlaceholder('11 haneli numaranız').fill(tc(5));
    await s.getByLabel('Ad', { exact: true }).fill('deniz');
    await s.getByLabel('Soyad', { exact: true }).fill('deneme');
    await s.locator('form select').selectOption('Büro Görevlisi');
    await s.getByRole('button', { name: 'Devam' }).click();

    await s.getByRole('heading', { name: 'Davet kodunuz var mı?' }).waitFor();
    await s.getByRole('button', { name: 'Davet kodum yok' }).click();
    await s.getByRole('heading', { name: 'Vakfınıza başvurun' }).waitFor();
    // Geri düğmesi yol seçimine döner; kodlu yolun ekranı da oradan açılır.
    await s.getByRole('button', { name: 'Geri' }).click();
    await s.getByRole('button', { name: 'Davet kodum var' }).click();
    await s.getByRole('heading', { name: 'Davet kodunuzu girin' }).waitFor();
    // Kod kutuları: tuş tuş yazılan küçük harf kutulara büyük harfle düşer, tire atılır; silme sondan siler.
    const kutular = async () => (await s.locator('.kod-kutu').allTextContents()).join('');
    await s.getByLabel('Davet kodu').pressSequentially('k7mp-4x');
    expect(await kutular()).toBe('K7MP4X');
    await s.getByLabel('Davet kodu').press('Backspace');
    expect(await kutular()).toBe('K7MP4');
    await s.getByRole('button', { name: 'Kodum yok, vakfıma başvuracağım' }).click();

    await s.getByPlaceholder('Vakıf, ilçe ya da il yazın').fill('deneme');
    await s.getByRole('option', { name: /Deneme SYDV/ }).click();
    // Başvurmadan önce başvurunun kime gideceği yazar.
    await s.getByText('Başvurunuz vakfınıza gider').waitFor();
    await s.getByRole('checkbox').check();
    await s.getByRole('button', { name: 'Başvur' }).click();

    await s.getByRole('heading', { name: 'Başvurunuz vakfınızın onayında' }).waitFor();
    await s.getByRole('list', { name: 'Başvurunun aşamaları' }).locator('[aria-current="step"]', { hasText: 'Vakfınızın onayı bekleniyor' }).waitFor();
    // Vazgeçen kişi kayıt ekranının başına döner.
    await s.getByRole('button', { name: 'Vazgeç' }).click();
    await s.getByRole('button', { name: 'Başlayalım' }).waitFor();
  });

  afterAll(() => deniz?.kapat());
});

describe('ikinci bilgisayar', () => {
  let ayse2: Program;

  it('yeni bilgisayar yalnızca T.C. ile eklenir: giriş, eski bilgisayarda aynı kod görülüp PIN ile onaylanınca açılır; istek Meşgul’de de bildirilir', async () => {
    // "Meşgul" mesaj bildirimlerini susturur; giriş isteği hesabın güvenliğiyle ilgilidir, yine bildirilir.
    await durumSec(ayse, 'mesgul');
    const once = (await ayse.bildirimler()).length;
    ayse2 = await programAc(sunucu);
    const kod = await ikinciBilgisayariEkle(ayse2, ayse, AYSE);
    expect((await ayse.bildirimler()).slice(once)).toContainEqual({ baslik: 'Yeni giriş isteği', metin: expect.stringContaining('adlı bilgisayardan hesabınıza giriş') });
    expect(kod.yenideki).toMatch(/^\d{6}$/);
    expect(kod.eskideki).toBe(kod.yenideki);
    // Onay penceresi iki bilgisayarın da kullanılacağını varsayar; taşınma ayrıca seçilir.
    expect(kod.varsayilan).toBe('ikisi');
    await ayse2.ana.locator('.profil-ad', { hasText: 'Ayşe DENEME' }).waitFor();
    // Köprü artık yeni bilgisayarda kullanılıyor: ilki kilitlenir, kilit ekranı nerede kullanıldığını yazar.
    const nerede = (p: Program) => kilitEkrani(p).getByRole('heading', { name: 'Köprü başka bilgisayarda açık' });
    await nerede(ayse).waitFor();
    // İlk bilgisayarda PIN girilince Köprü orada kullanılır, ikincisi kilitlenir.
    await kilidiAc(ayse);
    await nerede(ayse2).waitFor();
    await durumSec(ayse, 'cevrimici');
    await kendiDurumu(ayse, 'cevrimici');
  });

  it('başka bilgisayarımdan eklenen bilgisayarın uyarısı ana pencerede durur: kilit açılınca da görünür, "Tanıyorum" ile kalkar', async () => {
    const serit = (p: Program) => p.ana.getByRole('button', { name: /Hesabınıza yeni bir bilgisayar eklendi/ });
    // Üçüncü bilgisayarı ilk bilgisayar PIN ile onaylar: o uyarılmaz, hesabın öteki bilgisayarı uyarılır. Köprü
    // ikincide kullanılmıyor (kilitli), güvenlik bildirimi yine de çıkar.
    const ayse3 = await programAc(sunucu);
    try {
      await ikinciBilgisayariEkle(ayse3, ayse, AYSE);
      await expect.poll(() => ayse2.bildirimler()).toContainEqual({ baslik: 'Yeni bilgisayar', metin: expect.stringContaining('oturumunu kapatın') });
      await ayse3.ana.locator('.profil-ad', { hasText: 'Ayşe DENEME' }).waitFor();
      expect((await ayse.bildirimler()).map((b) => b.baslik)).not.toContain('Yeni bilgisayar');

      // Bildirim gözden kaçmış olabilir: uyarı kilit açılınca da yerindedir.
      await kilidiAc(ayse2);
      await serit(ayse2).click();
      const pencere = ayse2.ana.getByRole('dialog', { name: 'Bilgisayarlarım' });
      await pencere.locator('.etiket.uyari', { hasText: 'Yeni eklendi' }).waitFor();
      expect(await pencere.locator('.etiket.uyari').count()).toBe(1);
      await pencere.getByRole('button', { name: 'Tanıyorum' }).click();
      await serit(ayse2).waitFor({ state: 'detached' });
      expect(await pencere.locator('.etiket.uyari').count()).toBe(0);
      await pencere.locator('.dugmeler').getByRole('button', { name: 'Kapat' }).click();
      await kendiDurumu(ayse2, 'cevrimici');
      // Sonraki testler ilk bilgisayarı kullanır; onu onaylayan bilgisayar uyarılmamıştır.
      await kilidiAc(ayse);
      expect(await serit(ayse).count()).toBe(0);
      await kendiDurumu(ayse, 'cevrimici');
    } finally {
      await ayse3.kapat();
    }
  });

  // Program boşta kalmayı 30 saniyede bir denetler: üç geçiş iki dakikayı bulabilir.
  it('boşta duran ikinci bilgisayar hesabı Dışarıda göstermez; iki bilgisayar da boştaysa Dışarıda görünür, biri kullanılınca Çevrimiçi döner', { timeout: 150_000 }, async () => {
    // İkinci bilgisayara 10 dakikadır dokunulmuyor; program bunu 30 saniyede bir denetler. Ayşe ilk bilgisayarın
    // başında olduğu için başkaları onu Çevrimiçi görmeyi sürdürür.
    await kisiDurumu(burak, 'Ayşe DENEME', 'cevrimici');
    await ayse2.bostaKal(700);
    await expect(kisiDurumu(burak, 'Ayşe DENEME', 'disarida', 35_000)).rejects.toThrow();
    // İlk bilgisayar da boşta kalınca Dışarıda; Ayşe'nin kendi ekranında seçtiği durum (Çevrimiçi) durur.
    await ayse.bostaKal(700);
    await kisiDurumu(burak, 'Ayşe DENEME', 'disarida', 40_000);
    await kendiDurumu(ayse, 'cevrimici');
    await ayse.bostaKal(0);
    await kisiDurumu(burak, 'Ayşe DENEME', 'cevrimici', 40_000);
  });

  it('"Hesabımı bu bilgisayardan kaldır" öteki bilgisayarı söyler: yazışmalar oradan gelir, giriş oradan onaylanır; Vazgeç bir şey silmez', async () => {
    await ayse.ana.getByRole('button', { name: 'Ayarlar', exact: true }).click();
    await ayse.ana.getByRole('button', { name: 'Hesabımı bu bilgisayardan kaldır' }).click();
    const pencere = ayse.ana.getByRole('alertdialog', { name: 'Hesabınız bu bilgisayardan kaldırılsın mı?' });
    await pencere.getByText('bilgisayarınızdan yeniden gelir', { exact: false }).waitFor();
    const metin = await pencere.innerText();
    expect(metin).toContain('bilgisayarınızdan onay gerekir');
    expect(metin).not.toContain('son bilgisayar');
    await deneGorseli(ayse.ana, 'kaldir-iki-bilgisayar');
    await pencere.getByRole('button', { name: 'Vazgeç' }).click();
    await pencere.waitFor({ state: 'detached' });
    // Hesap bu bilgisayarda duruyor: ana ekran yerinde, giriş ekranına dönülmedi.
    await ayse.ana.getByPlaceholder('Kişi ya da vakıf ara').waitFor();
    expect(await ayse.ana.getByRole('button', { name: 'Başlayalım' }).count()).toBe(0);
  });

  afterAll(() => ayse2?.kapat());
});

describe('bilgisayarı kalmayan kişi', () => {
  let gul: Program;
  const GUL = { tc: tc(6), ad: 'Gül', soyad: 'Deneme' };

  it('hesabını bilgisayarından kaldıran kişiye yazılan mesaj saat işaretiyle bekler ve nedeni yazar; kişi yeniden girince kendiliğinden gider', async () => {
    gul = await programAc(sunucu);
    await kayitOl(gul, { ...GUL, kod: await sunucu.davet() });
    let sohbet = await sohbetAc(burak, 'Gül DENEME');
    const balon = (metin: string) => sohbet.locator('.balon.giden', { hasText: metin });
    const serit = () => sohbet.locator('.serit.uyari', { hasText: 'Köprü’ye girmiş bilgisayarı yok' });
    await mesajYaz(sohbet, 'Buradayken yazdım');
    await balon('Buradayken yazdım').locator('.isaret.teslim').waitFor();
    expect(await serit().count()).toBe(0);

    // Gül: Ayarlar → Hesabımı bu bilgisayardan kaldır. Tek bilgisayarı bu: pencere bunu ve sonuçlarını yazar.
    await gul.ana.getByRole('button', { name: 'Ayarlar', exact: true }).click();
    await gul.ana.getByRole('button', { name: 'Hesabımı bu bilgisayardan kaldır' }).click();
    const kaldirma = gul.ana.getByRole('alertdialog', { name: 'Hesabınız bu bilgisayardan kaldırılsın mı?' });
    await kaldirma.getByText('Hesabınızın açık olduğu son bilgisayar bu.').waitFor();
    expect(await kaldirma.innerText()).toMatch(/hiçbir yerden geri gelmez[\s\S]*vakıf müdürünüzün onayı[\s\S]*en çok 7 gün/);
    await deneGorseli(gul.ana, 'kaldir-son-bilgisayar');
    await kaldirma.getByRole('button', { name: 'Kaldır', exact: true }).click();
    await gul.ana.getByRole('button', { name: 'Başlayalım' }).waitFor();

    // Burak'ın açık sohbeti bunu yazmadan önce bilir: şerit kendiliğinden çıkar; sohbet yeniden açılınca açılışta durur.
    await serit().waitFor();
    expect(await serit().innerText()).toContain('Yazdıklarınız bu bilgisayarda bekler');
    await sohbetiKapat(burak, sohbet);
    sohbet = await sohbetAc(burak, 'Gül DENEME');
    await serit().waitFor();
    await deneGorseli(sohbet, 'sohbet-bilgisayar-yok');

    // Mesaj "gönderilemedi" olmaz: saat işaretiyle bekler, yazma alanının üstünde nedeni ve süresi yazar.
    await mesajYaz(sohbet, 'Yokken yazdım');
    await balon('Yokken yazdım').locator('.isaret.bekliyor').waitFor();
    await serit().waitFor();
    expect(await serit().innerText()).toContain('7 gün içinde giriş yapmazsa gönderilmez');
    expect(await sohbet.getByRole('button', { name: 'Yeniden dene' }).count()).toBe(0);

    // Gül aynı bilgisayarda yeniden girer: Burak hiçbir şey yapmadan mesaj gider, şerit kalkar. Burak'ın Köprü'sü o
    // sırada kilitlidir: pencere girişi haber almaz, kilit açılınca yeniden sorar.
    await burak.ekraniKilitle();
    await kilitEkrani(burak).waitFor();
    await kayitOl(gul, { ...GUL, kod: await sunucu.davet(true) });
    await kisiSatiri(gul, 'Burak DENEME').locator('.alt-yazi', { hasText: 'Yokken yazdım' }).waitFor();
    await kilidiAc(burak);
    await balon('Yokken yazdım').locator('.isaret.teslim').waitFor();
    await serit().waitFor({ state: 'detached' });
    await sohbetiKapat(burak, sohbet);
  });

  afterAll(() => gul?.kapat());
});

describe('yeni bilgisayara taşınma', () => {
  let ipek: Program;
  let ipek2: Program;
  const IPEK = { tc: tc(8), ad: 'İpek', soyad: 'Deneme' };

  it('"Yeni bilgisayara taşınıyorum" seçilince yazışmalar yeni bilgisayara geçer, eski bilgisayardaki oturum kapanır ve nedeni bildirilir', async () => {
    ipek = await programAc(sunucu);
    await kayitOl(ipek, { ...IPEK, kod: await sunucu.davet() });
    const sohbet = await sohbetAc(burak, 'İpek DENEME');
    await mesajYaz(sohbet, 'Taşınmadan önce yazıldı');
    await kisiSatiri(ipek, 'Burak DENEME').locator('.alt-yazi', { hasText: 'Taşınmadan önce yazıldı' }).waitFor();

    ipek2 = await programAc(sunucu);
    await ikinciBilgisayariEkle(ipek2, ipek, IPEK, true);
    // Yeni bilgisayar yazışmaları içe aldı: sohbet listesinde eski mesajla durur.
    await kisiSatiri(ipek2, 'Burak DENEME').locator('.alt-yazi', { hasText: 'Taşınmadan önce yazıldı' }).waitFor();
    await expect.poll(async () => (await ipek2.bildirimler()).map((b) => b.baslik)).toContain('Hesabınız bu bilgisayara taşındı');
    // Eski bilgisayar: oturum kapandı, hesap kaldırıldı, karşılama ekranına dönüldü.
    await ipek.ana.getByRole('button', { name: 'Başlayalım' }).waitFor();
    expect((await ipek.bildirimler()).map((b) => b.baslik)).toContain('Hesabınız taşındı');
    // Yeni mesajlar artık yalnızca yeni bilgisayara gelir.
    await mesajYaz(sohbet, 'Taşındıktan sonra yazıldı');
    await kisiSatiri(ipek2, 'Burak DENEME').locator('.alt-yazi', { hasText: 'Taşındıktan sonra yazıldı' }).waitFor();
    await sohbetiKapat(burak, sohbet);
  });

  afterAll(async () => {
    await ipek?.kapat();
    await ipek2?.kapat();
  });
});

describe('yeniden başlatma', () => {
  beforeAll(
    tanili('yeniden başlatma hazırlığı', async () => {
      await durumSec(ayse, 'cevrimici');
      await kisiDurumu(burak, 'Ayşe DENEME', 'cevrimici');
      await mesajYaz(ayseninSohbeti, 'Kapanmadan önceki son mesaj');
      await ifadeBirak(ayseninSohbeti, 'Kapanmadan önceki son mesaj', 'Beğen');
      // İfadenin yazıldığı görülmeden kilitlenmez: CI'da (2026-12-24) ifade iki programa da hiç işlenmeden program
      // kapandı, eksiği yeniden açılışı deneyen test fark etti. İfade burada tutmazsa kusur yeniden açılışta değildir.
      await kisiSatiri(ayse, 'Burak DENEME').locator('.alt-yazi', { hasText: 'Siz 👍 bıraktınız: Kapanmadan önceki son mesaj' }).waitFor();
      // Ekran kilitlenir (kendiliğinden Dışarıda), bilgisayar bu hâlde kapatılır ve yeniden açılır.
      await ayse.ekraniKilitle();
      await kisiDurumu(burak, 'Ayşe DENEME', 'disarida');
      await ayse.kapat();
      await kisiDurumu(burak, 'Ayşe DENEME', 'cevrimdisi');
      ayse = await programAc(sunucu, ayse.dizin);
      await kilidiAc(ayse);
      await kisiSatiri(burak, 'Ayşe DENEME').locator('.avatar-nokta:not(.cevrimdisi)').waitFor();
    }),
  );

  it('yeniden açılan program aynı hesapla, PIN ile açılır ve eski yazışmayı gösterir', async () => {
    await ayse.ana.locator('.profil-ad', { hasText: 'Ayşe DENEME' }).waitFor();
    await kisiSatiri(ayse, 'Burak DENEME').locator('.alt-yazi', { hasText: 'Siz 👍 bıraktınız: Kapanmadan önceki son mesaj' }).waitFor();
    const sohbet = await sohbetAc(ayse, 'Burak DENEME');
    await sohbet.locator('.balon.gelen', { hasText: 'Hazır, gönderiyorum' }).waitFor();
    // Kapanmadan önce verilen boyut ("mesajlaşma") yeni açılışta da geçerlidir.
    expect(await pencereBoyutu(ayse, sohbet)).toEqual([640, 560]);
  });

  it('ekranı kilitliyken (Dışarıda görünürken) kapanan program, açılıp PIN girilince Çevrimiçi döner', async () => {
    // Kendiliğinden Dışarıda hesaba kaydedilmez: yeni bağlantı boşta sayılmaz, kişi seçtiği durumla görünür.
    await kisiDurumu(burak, 'Ayşe DENEME', 'cevrimici', 5_000);
  });
});

describe('Köprü yönetimi', () => {
  let kerem: Program;
  const KEREM = { tc: tc(9), ad: 'Kerem', soyad: 'Deneme' };

  it('açılışta iller ve katılım; ile tıklayınca ilin vakıfları, vakfa tıklayınca o vakfın yönetim paneli', async () => {
    kerem = await programAc(sunucu);
    await kayitOl(kerem, { ...KEREM, kod: await sunucu.davet() });
    // Genel yönetici yapılır; program yetkiyi yeniden açılınca alır.
    await sunucu.yoneticiYap('Kerem', 'DENEME');
    await kerem.kapat();
    kerem = await programAc(sunucu, kerem.dizin);
    await kilidiAc(kerem);

    await kerem.ana.getByRole('button', { name: 'Ayarlar', exact: true }).click();
    await kerem.ana.getByRole('button', { name: /Köprü yönetimi/ }).click();
    const panel = kerem.ana.getByRole('dialog', { name: 'Köprü yönetimi' });
    // Genel yönetici bütün illeri görür: katılımı olan il üstte, ötekiler katlanmış başlığın altında.
    const il = panel.getByRole('button', { name: /^Ankara.*katıldı/ });
    await il.waitFor();
    expect(await il.innerText()).toMatch(/vakıftan \d+ katıldı · \d+ üye/);
    await panel.getByText(/Henüz katılım olmayan \d+ il/).waitFor();
    await deneGorseli(kerem.ana, 'kopru-yonetimi');

    // İlin sayfası: katılan vakıflar; geri düğmesi il listesine döner.
    await il.click();
    await panel.getByRole('heading', { name: 'Katılan vakıflar' }).waitFor();
    const vakif = panel.getByRole('button', { name: /^Deneme SYDV/ });
    await vakif.waitFor();
    await deneGorseli(kerem.ana, 'kopru-yonetimi-il');
    await panel.getByRole('button', { name: 'İller' }).click();
    await il.waitFor();

    // Yavaş ağ: Deneme'nin yanıtı gelmeden Yenikent'e tıklanır ve onun paneli kapatılır. Geç gelen yanıt Deneme'nin
    // panelini açmaz (davet kodu yanlış vakıf için üretilirdi).
    await kerem.app.evaluate(({ ipcMain }) => {
      type Isleyici = (...a: unknown[]) => Promise<unknown>;
      const isleyiciler = (ipcMain as unknown as { _invokeHandlers: Map<string, Isleyici> })._invokeHandlers;
      const g = globalThis as unknown as { __gecYanit: boolean };
      const asil = isleyiciler.get('yonetim')!;
      isleyiciler.set('yonetim', async (...a) => {
        isleyiciler.set('yonetim', asil);
        const yanit = await asil(...a);
        await new Promise((ok) => setTimeout(ok, 1500));
        g.__gecYanit = true;
        return yanit;
      });
    });
    const yonetim = kerem.ana.getByRole('dialog', { name: 'Vakıf yönetimi' });
    await il.click();
    await vakif.click();
    await panel.getByRole('button', { name: /^Yenikent SYDV/ }).click();
    await yonetim.getByText('Yenikent SYDV').first().waitFor();
    await kerem.ana.keyboard.press('Escape');
    await yonetim.waitFor({ state: 'detached' });
    await expect.poll(() => kerem.app.evaluate(() => (globalThis as unknown as { __gecYanit?: boolean }).__gecYanit)).toBe(true);
    await kerem.ana.waitForTimeout(300);
    expect(await yonetim.count()).toBe(0);

    // Vakfa tıklayınca o vakfın yönetim paneli açılır.
    await vakif.click();
    await yonetim.waitFor();
  });

  it('müdürü olmayan vakfa vakıf sorumlusu atanır; sorumlu vakfı yönetir, müdür katılınca sorumluluğu kaldırır', async () => {
    const ali = await programAc(sunucu);
    await kayitOl(ali, { tc: tc(11), ad: 'Ali', soyad: 'Deneme', kod: await sunucu.davet(false, 'yenikent') });

    // Yönetici Yenikent'i arayıp açar: müdür yok, personeli sorumlu yapabilir.
    const yonetim = kerem.ana.getByRole('dialog', { name: 'Vakıf yönetimi' });
    await kerem.ana.keyboard.press('Escape');
    await yonetim.waitFor({ state: 'detached' });
    const panel = kerem.ana.getByRole('dialog', { name: 'Köprü yönetimi' });
    await panel.getByPlaceholder('Vakıf, ilçe ya da il yazın').fill('yenikent');
    await panel.getByRole('button', { name: /^Yenikent SYDV/ }).click();
    await yonetim.getByText('Bu vakfın müdürü Köprü’de değil').waitFor();
    const aliSatiri = yonetim.locator('.uye-satir', { hasText: 'Ali' });
    await aliSatiri.getByRole('button', { name: 'Sorumlu yap' }).click();
    const pinPenceresi = kerem.ana.getByRole('dialog', { name: 'PIN' });
    await pinPenceresi.waitFor();
    // Dışına tıklamak yalnızca PIN penceresini kapatır, arkasındaki vakıf paneli durur.
    await kerem.ana.mouse.click(5, 5);
    await pinPenceresi.waitFor({ state: 'detached' });
    expect(await yonetim.count()).toBe(1);
    await aliSatiri.getByRole('button', { name: 'Sorumlu yap' }).click();
    await pinPenceresi.waitFor();
    await pinYaz(kerem.ana);
    await aliSatiri.getByText('Vakıf sorumlusu', { exact: true }).waitFor();
    // Kişi kendi ünvanıyla görünür.
    expect(await aliSatiri.innerText()).toContain('Büro Görevlisi');
    await deneGorseli(kerem.ana, 'vakif-sorumlusu-atama');

    // Sorumlunun programına Vakıf yönetimi gelir; davet kodu üretir.
    await ali.ana.getByRole('button', { name: 'Ayarlar', exact: true }).click();
    await ali.ana.getByRole('button', { name: /Vakıf yönetimi/ }).click();
    const aliYonetim = ali.ana.getByRole('dialog', { name: 'Vakıf yönetimi' });
    await aliYonetim.getByText('başvuruları vakıf sorumlusu olarak onaylıyorsunuz').waitFor();
    await aliYonetim.getByRole('button', { name: 'Yeni davet kodu' }).click();
    await ali.ana.getByRole('dialog', { name: 'Yeni davet kodu' }).getByRole('button', { name: 'Tamam' }).click();
    await deneGorseli(ali.ana, 'vakif-sorumlusu');
    await ali.ana.keyboard.press('Escape');
    await aliYonetim.waitFor({ state: 'detached' });

    // Müdür katılır: sorumluyu listede görür ve sorumluluğunu kaldırır.
    const nur = await programAc(sunucu);
    await kayitOl(nur, { tc: tc(12), ad: 'Nur', soyad: 'Deneme', kod: await sunucu.davet(true, 'yenikent') });
    await nur.ana.getByRole('button', { name: 'Ayarlar', exact: true }).click();
    await nur.ana.getByRole('button', { name: /Vakıf yönetimi/ }).click();
    const nurYonetim = nur.ana.getByRole('dialog', { name: 'Vakıf yönetimi' });
    await nurYonetim.getByText('Köprü yönetiminin atadığı personeldir').waitFor();
    const aliSatiriMudurde = nurYonetim.locator('.uye-satir', { hasText: 'Ali' });
    await aliSatiriMudurde.getByText('Vakıf sorumlusu', { exact: true }).waitFor();
    // Müdür, sorumlunun bilgisini düzeltemez ve onu çıkaramaz (önce sorumluluğu kaldırılır).
    expect(await aliSatiriMudurde.getByRole('button', { name: /bilgilerini düzelt|vakıftan çıkar/ }).count()).toBe(0);
    await deneGorseli(nur.ana, 'vakif-sorumlusu-mudur');
    await aliSatiriMudurde.getByRole('button', { name: 'Sorumluluğu kaldır' }).click();
    await nur.ana.getByRole('dialog', { name: 'PIN' }).waitFor();
    await pinYaz(nur.ana);
    await aliSatiriMudurde.getByText('Vakıf sorumlusu', { exact: true }).waitFor({ state: 'detached' });

    // Sorumluluğu kalkan kişinin Ayarlar'ından Vakıf yönetimi kalkar.
    const ayarlar = ali.ana.getByRole('dialog', { name: 'Ayarlar' });
    if ((await ayarlar.count()) === 0) await ali.ana.getByRole('button', { name: 'Ayarlar', exact: true }).click();
    await ayarlar.waitFor();
    await expect.poll(() => ayarlar.getByRole('button', { name: /Vakıf yönetimi/ }).count()).toBe(0);
    await Promise.all([ali.kapat(), nur.kapat()]);
  });

  afterAll(() => kerem?.kapat());
});

describe('kişisel veri başvurusu', () => {
  const serit = (p: Program, metin: string) => p.ana.locator('.okunmamis-serit').filter({ hasText: metin });

  it('üye programdan başvurur; kurucuya haber gider ve o cevaplar; üye cevabı ana ekrandaki şeritten açıp okur', { timeout: 150_000 }, async () => {
    const veli = await programAc(sunucu);
    let selin = await programAc(sunucu);
    await kayitOl(veli, { tc: tc(14), ad: 'Veli', soyad: 'Deneme', kod: await sunucu.davet() });
    await kayitOl(selin, { tc: tc(15), ad: 'Selin', soyad: 'Deneme', kod: await sunucu.davet() });
    // Kurucu (veri sorumlusu) yapılır; program yetkiyi yeniden açılınca alır.
    await sunucu.kurucuYap('Selin', 'DENEME');
    await selin.kapat();
    selin = await programAc(sunucu, selin.dizin);
    await kilidiAc(selin);

    // Üye: Ayarlar → Kişisel veri başvurusu. İlk başvuruda form doğrudan açıktır.
    const TALEP = 'Ünvanım yanlış görünüyor, düzeltilmesini istiyorum.';
    await veli.ana.getByRole('button', { name: 'Ayarlar', exact: true }).click();
    await veli.ana.getByRole('button', { name: /Kişisel veri başvurusu/ }).click();
    const basvuru = veli.ana.getByRole('dialog', { name: 'Kişisel veri başvurusu' });
    const gonder = basvuru.getByRole('button', { name: 'Başvuruyu gönder' });
    expect(await gonder.isDisabled()).toBe(true);
    await basvuru.getByLabel('Konu').selectOption('duzeltme');
    await basvuru.getByLabel('Talebiniz').fill(TALEP);
    const bildirimOnce = (await selin.bildirimler()).length;
    await gonder.click();
    // Başvuru listeye girer: konu, metin ve cevabın en geç verileceği gün.
    await basvuru.getByText(TALEP).waitFor();
    await basvuru.getByText(/^Düzeltme · /).waitFor();
    await basvuru.getByText(/^En geç /).waitFor();
    await deneGorseli(veli.ana, 'kvkk-basvuru-yapildi');
    await basvuru.getByRole('button', { name: 'Kapat' }).click();
    await basvuru.waitFor({ state: 'detached' });

    // Kurucu: şerit ve içeriksiz bildirim; pencerede başvuran ve talebi görünür.
    await serit(selin, '1 kişisel veri başvurusu bekliyor').waitFor();
    expect((await selin.bildirimler()).slice(bildirimOnce)).toContainEqual({ baslik: 'Kişisel veri başvurusu', metin: expect.stringContaining('30 gün') });
    await serit(selin, '1 kişisel veri başvurusu bekliyor').click();
    const yonetim = selin.ana.getByRole('dialog', { name: 'Kişisel veri başvuruları' });
    await yonetim.getByText('Veli DENEME · DENEME').waitFor();
    await yonetim.getByText(TALEP).waitFor();
    await yonetim.getByText('30 gün kaldı').waitFor();
    await yonetim.getByRole('button', { name: 'Cevapla' }).click();
    const CEVAP = 'Ünvanınızı vakıf müdürünüz düzeltebilir; kendisine ilettim.';
    await yonetim.getByLabel('Veli DENEME için cevap').fill(CEVAP);
    await deneGorseli(selin.ana, 'kvkk-cevap-yaziliyor');
    const veliBildirimOnce = (await veli.bildirimler()).length;
    await yonetim.getByRole('button', { name: 'Cevabı gönder' }).click();
    await yonetim.getByText('Cevaplandı').waitFor();
    await yonetim.getByText(CEVAP).waitFor();
    // Cevap bir kez yazılır: "Cevapla" düğmesi kalkar, kurucunun şeridi söner.
    await yonetim.getByRole('button', { name: 'Cevapla' }).waitFor({ state: 'detached' });
    await yonetim.getByRole('button', { name: 'Kapat' }).click();
    await serit(selin, 'kişisel veri başvurusu bekliyor').waitFor({ state: 'detached' });

    // Üye: şerit ve bildirim; bildirim cevabın metnini taşımaz. Şeritten açınca cevap okunur, şerit söner.
    await serit(veli, 'Kişisel veri başvurunuz cevaplandı').waitFor();
    const gelen = (await veli.bildirimler()).slice(veliBildirimOnce);
    expect(gelen).toContainEqual({ baslik: 'Kişisel veri başvurunuz cevaplandı', metin: expect.stringContaining('Ayarlar') });
    expect(gelen.some((b) => b.metin.includes(CEVAP))).toBe(false);
    await deneGorseli(veli.ana, 'kvkk-cevap-seridi');
    await serit(veli, 'Kişisel veri başvurunuz cevaplandı').click();
    await basvuru.getByText(CEVAP).waitFor();
    await basvuru.getByText('Cevaplandı').waitFor();
    await deneGorseli(veli.ana, 'kvkk-cevap-okundu');
    await basvuru.getByRole('button', { name: 'Kapat' }).click();
    await serit(veli, 'Kişisel veri başvurunuz cevaplandı').waitFor({ state: 'detached' });
  });
});

describe('ilk giriş', () => {
  it('ilk okumanın geciken yanıtı, o arada olayla gelen profilin ve bağlantı bilgisinin üstüne yazmaz', async () => {
    const yeni = await programAc(sunucu);
    try {
      // PIN belirlenince ana ekran, bağlantı kurulmadan açılır ve profili sorar: o anki yanıt boştur, profil az sonra
      // olayla gelir. Yanıt ile olayın sırası garanti değildir; burada yanıt bilerek olaydan sonra ulaştırılır.
      await yeni.app.evaluate(({ ipcMain }) => {
        type Isleyici = (...a: unknown[]) => Promise<unknown>;
        const isleyiciler = (ipcMain as unknown as { _invokeHandlers: Map<string, Isleyici> })._invokeHandlers;
        for (const kanal of ['ben', 'bagli']) {
          const asil = isleyiciler.get(kanal)!;
          isleyiciler.set(kanal, async (...a) => {
            const yanit = await asil(...a);
            await new Promise((ok) => setTimeout(ok, 1500));
            return yanit;
          });
        }
      });
      await kayitOl(yeni, { tc: tc(13), ad: 'Seda', soyad: 'Deneme', kod: await sunucu.davet() });
      const ayarlar = yeni.ana.getByRole('button', { name: 'Ayarlar', exact: true });
      await ayarlar.waitFor({ timeout: 10_000 });
      await new Promise((r) => setTimeout(r, 2000));
      expect(await ayarlar.count()).toBe(1);
      expect(await yeni.ana.locator('.ana').innerText()).toContain('Sunucuya bağlı');
    } finally {
      await yeni.kapat();
    }
  });
});
