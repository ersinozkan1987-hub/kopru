import { randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import pg from 'pg';
import { grupSohbeti, SILME_SURESI_MS } from '@sydv/shared';
import { pgDb, pgliteDb, semaKur, type Db } from '../../server/src/db.js';
import { basvuruOnayla, davetOlustur, SUNUCU_KARARI, vakifOlustur } from '../../server/src/uyelik.js';
import { CIHAZ_OMRU_GUN, eskileriTemizle, uygulamaKur } from '../../server/src/uygulama.js';
import type { Olay } from '../src/ortak';
import type { Cekirdek } from '../src/main/cekirdek';
import { tc } from './tc';

/*
 * Uçtan uca: gerçek sunucu (bellekte PGlite) ve her biri kendi klasöründe çalışan gerçek Cekirdek'ler.
 * Yalnızca Electron taklit edilir (klasör, ağ, şifreli depolama); Signal, şifreli geçmiş ve WebSocket gerçektir.
 */

const SIR = 'test-sirri-test-sirri-test-sirri-123';
const PIN = '2580';
const dizinler: string[] = [];
const istemciler: Istemci[] = [];
let adres = '';
let db: Db;
/** TEST_DATABASE_URL verilirse sunucu gerçek PostgreSQL'de (boş bir veritabanında) çalışır; yoksa bellekte PGlite. */
const PG_URL = process.env.TEST_DATABASE_URL;
let vtKapat: () => Promise<unknown>;
let vakifId = 0;
let kapat: () => Promise<unknown>;
/** Sunucunun saatlik temizliği (testte elle çalıştırılır). */
let temizle: () => Promise<void>;
/** Testin kestiği istekler: doğru dönen adrese giden istek ağ hatası verir. */
let agBozuk: (url: string) => boolean = () => false;
/** Programların Chromium ağ katmanına verdiği istekler ve önbellek seçenekleri. */
const istekler: { url: string; cache: RequestCache | undefined }[] = [];
/** Chromium HTTP önbelleğinin kaç kez silindiği. */
let onbellekSilme = 0;

const geciciDizin = async () => {
  const d = await mkdtemp(join(tmpdir(), 'sydv-uu-'));
  dizinler.push(d);
  return d;
};

async function bekle<T>(f: () => T | Promise<T>, ne: string, ms = 8000): Promise<NonNullable<T>> {
  const son = Date.now() + ms;
  for (;;) {
    const d = await f();
    if (d) return d as NonNullable<T>;
    if (Date.now() > son) throw new Error(`beklenen olmadı: ${ne}`);
    await new Promise((r) => setTimeout(r, 20));
  }
}

interface Istemci {
  c: Cekirdek;
  dizin: string;
  olaylar: Olay[];
  bildirimler: string[];
  bildirimMetinleri: string[];
  /** Verilen türden, koşula uyan olay gelene kadar bekler. */
  olay: <T extends Olay['t']>(t: T, kosul?: (o: Extract<Olay, { t: T }>) => boolean) => Promise<Extract<Olay, { t: T }>>;
  durdur: () => void;
}

/** Testteki programın sürümü; sunucuya bağlanırken bunu bildirir. */
const PROGRAM_SURUMU = '9.9.9';

/** Kendi klasörü olan bir program kopyası: modüller yeniden yüklenir ki depo yolları karışmasın. */
async function istemci(dizin?: string): Promise<Istemci> {
  const d = dizin ?? (await geciciDizin());
  vi.resetModules();
  vi.doMock('electron', () => ({
    app: { getPath: () => d, getVersion: () => PROGRAM_SURUMU },
    net: {
      fetch: (...a: Parameters<typeof fetch>) => {
        istekler.push({ url: String(a[0]), cache: a[1]?.cache });
        return agBozuk(String(a[0])) ? Promise.reject(new TypeError('ağ yok')) : fetch(...a);
      },
    },
    session: { defaultSession: { clearCache: async () => void onbellekSilme++ } },
    safeStorage: {
      isAsyncEncryptionAvailable: async () => true,
      encryptStringAsync: async (s: string) => Buffer.from(s),
      decryptStringAsync: async (b: Buffer) => ({ result: b.toString() }),
    },
  }));
  const { Cekirdek } = await import('../src/main/cekirdek');
  const c = new Cekirdek(adres);
  const olaylar: Olay[] = [];
  const bildirimler: string[] = [];
  const bildirimMetinleri: string[] = [];
  c.on('olay', (o) => olaylar.push(o));
  c.on('bildirim', (b) => (bildirimler.push(b.baslik), bildirimMetinleri.push(b.metin)));
  await c.baslat();
  const i: Istemci = {
    c,
    dizin: d,
    olaylar,
    bildirimler,
    bildirimMetinleri,
    olay: (t, kosul = () => true) =>
      bekle(() => olaylar.find((o): o is Extract<Olay, { t: typeof t }> => o.t === t && kosul(o as never)), `olay ${t}`),
    // Programda kapanış süreç çıkışıdır; testte bağlantı elle kapatılır (yoksa yeniden bağlanmayı dener).
    durdur: () => (c as unknown as { ag: { kapat(): void } | null }).ag?.kapat(),
  };
  istemciler.push(i);
  return i;
}

/** PIN'den sonra bağlanıp ilk listeleri almış olmasını bekler. */
const hazir = async (i: Istemci) => {
  await i.olay('baglanti', (o) => o.bagli);
  await i.olay('kisiler');
  await bekle(() => i.c.ben, 'ben');
};

/** Programın iç kuyruğu ve bağlantısı: testte kuyruk bekletilir, gelen ve giden sunucu mesajları izlenir. */
const ic = (i: Istemci) =>
  i.c as unknown as {
    sirala<T>(ad: string, f: () => Promise<T>): Promise<T>;
    oturum: {
      ag: {
        on(olay: 'mesaj', f: (m: GelenMesaj) => void): void;
        emit(olay: 'oturum_gecersiz' | 'bagli'): void;
        gonder(m: { t: string; zarf_idler?: number[]; kopyalar?: { cihaz_id: number }[] }): boolean;
      };
    };
  };
type GelenMesaj = { t: string; id?: number; mesaj_id?: string };

/** Programın sunucuya gönderdiği onaylar (her biri bir mesaj; içinde zarf kimlikleri). */
function onaylariIzle(i: Istemci): number[][] {
  const ag = ic(i).oturum.ag;
  const onaylar: number[][] = [];
  const asil = ag.gonder.bind(ag);
  ag.gonder = (m) => {
    if (m.t === 'ack') onaylar.push(m.zarf_idler!);
    return asil(m);
  };
  return onaylar;
}

/** Programa sunucudan gelen mesajlar, geliş sırasıyla. */
function gelenleriIzle(i: Istemci): GelenMesaj[] {
  const gelenler: GelenMesaj[] = [];
  ic(i).oturum.ag.on('mesaj', (m) => gelenler.push(m));
  return gelenler;
}

/** Verilen mesajı taşıyan zarf programa geldiyse zarfın kimliği. */
const gelenZarf = (gelenler: GelenMesaj[], mesajId: string) => gelenler.find((m) => m.t === 'zarf' && m.mesaj_id === mesajId)?.id;

/** Programın kuyruğunu `birak` çağrılana kadar bekletir: bu sırada gelenler kuyrukta birikir. */
function kuyruguBeklet(i: Istemci): () => void {
  let birak!: () => void;
  void ic(i).sirala('test: bekletme', () => new Promise<void>((r) => (birak = r)));
  return () => birak();
}

/** Dosyayı okunamaz ve yazılamaz yapar (yerine aynı adlı klasör konur); dönen işlev eski haline getirir. */
async function dosyayiKilitle(yol: string): Promise<() => Promise<void>> {
  await rename(yol, `${yol}.asil`);
  await mkdir(yol);
  return async () => {
    await rm(yol, { recursive: true });
    await rename(`${yol}.asil`, yol);
  };
}

/** Zarf sunucuda duruyor mu (onaylanan zarf silinir). */
const zarfBekliyor = async (id: number) => (await db.query('SELECT 1 FROM zarf WHERE id = $1', [id])).rows.length > 0;

/** Gönderenin geçmişinden, metni verilen mesajın kimliği. */
const mesajKimligi = async (i: Istemci, sohbetId: number, metin: string) => (await i.c.mesaj.gecmis(sohbetId)).find((m) => m.metin === metin)!.mesaj_id;

const davet = async (mudur: boolean) => (await davetOlustur(db, SIR, { vakifId, olusturanId: null, mudur })).kod;

async function uye(n: number, ad: string, mudur = false): Promise<Istemci> {
  const i = await istemci();
  await i.c.katil({ tc: tc(n), ad, soyad: 'Deneme', unvan: 'Büro Görevlisi', kod: await davet(mudur) });
  expect(i.c.asama).toBe('pin_olustur');
  await i.c.pinOlustur(PIN);
  expect(i.c.asama).toBe('hazir');
  await hazir(i);
  return i;
}

let a: Istemci;
let b: Istemci;

beforeAll(async () => {
  if (PG_URL) {
    const havuz = new pg.Pool({ connectionString: PG_URL });
    db = pgDb(havuz);
    vtKapat = () => havuz.end();
  } else {
    const lite = new PGlite();
    db = pgliteDb(lite);
    vtKapat = () => lite.close();
  }
  await semaKur(db);
  await db.query('DELETE FROM vakif');
  // Cihaz kimlikleri canlıdaki gibi 127'yi geçmiş olsun: libsignal cihaz numarası olarak yalnızca 1–127'yi kabul eder.
  await db.query("SELECT setval('cihaz_id_seq', 1000)");
  const dizin = await geciciDizin();
  const { app, baglam } = await uygulamaKur(db, { tcSirri: SIR, dosyaDizini: dizin, fotoDizini: join(dizin, 'fotolar'), kayitSiniri: 1000, basvuruSiniri: 1000 });
  await app.listen({ host: '127.0.0.1', port: 0 });
  adres = `http://127.0.0.1:${(app.server.address() as AddressInfo).port}`;
  kapat = () => app.close();
  temizle = () => eskileriTemizle(baglam);
  vakifId = await vakifOlustur(db, 'DENEME', 'Merkez', 'Ankara');
  a = await uye(1, 'Ayşe', true);
  b = await uye(2, 'Burak');
}, 60_000);

afterAll(async () => {
  for (const i of istemciler) i.durdur();
  await kapat?.();
  await vtKapat?.();
  vi.doUnmock('electron');
  for (const d of dizinler) await rm(d, { recursive: true, force: true }).catch(() => {});
});

describe('uçtan uca mesajlaşma', { timeout: 30_000 }, () => {
  it('program bağlanırken sürümünü sunucuya bildirir', async () => {
    const { rows } = await db.query<{ surum: string | null }>(
      'SELECT c.surum FROM cihaz c WHERE c.kullanici_id = ANY($1::int[]) AND c.iptal IS NULL ORDER BY c.id',
      [[a.c.ben!.id, b.c.ben!.id]],
    );
    expect(rows).toEqual([{ surum: PROGRAM_SURUMU }, { surum: PROGRAM_SURUMU }]);
  });

  it('metin gider, teslim ve okundu bilgisi geri gelir', async () => {
    const [aId, bId] = [a.c.ben!.id, b.c.ben!.id];
    await a.c.mesaj.mesajGonder(bId, 'selam');
    const gelen = await b.olay('mesaj', (o) => o.kayit.metin === 'selam');
    expect(gelen).toMatchObject({ kisi_id: aId, kayit: { yon: 'gelen' } });
    expect(b.bildirimler).toContain('Ayşe DENEME');
    expect(b.c.kisiListesi()).toMatchObject({ sohbetler: [aId], okunmamis: { [aId]: 1 } });
    const id = gelen.kayit.mesaj_id;
    await a.olay('mesaj_durum', (o) => o.mesaj_id === id && o.durum === 'teslim');
    await b.c.mesaj.okundu(aId);
    await a.olay('mesaj_durum', (o) => o.mesaj_id === id && o.durum === 'okundu');
    expect((await a.c.mesaj.gecmis(bId)).find((m) => m.mesaj_id === id)).toMatchObject({ yon: 'giden', durum: 'okundu', metin: 'selam' });
  });

  it('duyuru olayı pencereye okunmamışlara etkisiyle ulaşır; yeni duyuruda bildirim çıkar', async () => {
    await a.c.sunucu.duyuruYaz('vakif', 'Yarın toplantı');
    const yeni = await b.olay('duyuru', (o) => o.okunmamis !== undefined);
    const [d] = await b.c.sunucu.duyurular();
    expect(d).toMatchObject({ metin: 'Yarın toplantı', okundu: false });
    expect(yeni).toEqual({ t: 'duyuru', okunmamis: d!.id });
    expect(b.bildirimler).toContain('Duyuru: Ayşe DENEME');
    // Yazanın kendi duyurusu okunmuş sayılır: programına yalın olay gider, bildirim çıkmaz.
    expect(await a.olay('duyuru')).toEqual({ t: 'duyuru' });
    expect(a.bildirimler).not.toContain('Duyuru: Ayşe DENEME');
    await b.c.sunucu.duyuruOkundu();
    expect(await b.olay('duyuru', (o) => !!o.okunan)).toEqual({ t: 'duyuru', okunan: [d!.id] });
    await a.c.sunucu.duyuruSil(d!.id);
  });

  it('yanıt, düzenleme ve ifade karşı tarafa ulaşır', async () => {
    const [aId, bId] = [a.c.ben!.id, b.c.ben!.id];
    const ilk = (await b.c.mesaj.gecmis(aId)).find((m) => m.metin === 'selam')!;
    await b.c.mesaj.mesajGonder(aId, 'aleyküm selam', ilk.mesaj_id);
    const yanit = await a.olay('mesaj', (o) => o.kayit.metin === 'aleyküm selam');
    // Yanıtlanan mesajı Ayşe yazmıştı: onun ekranında "ben".
    expect(yanit.kayit.yanit).toMatchObject({ mesaj_id: ilk.mesaj_id, ozet: 'selam', kimden: 'ben' });

    await b.c.mesaj.mesajDuzenle(aId, yanit.kayit.mesaj_id, 've aleyküm selam');
    await a.olay('mesaj_duzenle', (o) => o.mesaj_id === yanit.kayit.mesaj_id && o.metin === 've aleyküm selam');

    await a.c.mesaj.ifadeBirak(bId, yanit.kayit.mesaj_id, '👍');
    const ifade = await b.olay('mesaj_ifade', (o) => o.mesaj_id === yanit.kayit.mesaj_id);
    expect(ifade.ifadeler).toEqual({ karsi: '👍' });

    // Listede son hareket ifadedir: iki tarafta da kimin bıraktığı yazar; sıra, saat ve okunmamış sayısı değişmez.
    const satir = (i: Istemci, id: number) => i.c.kisiListesi().ozetler[id];
    const okunmamis = b.c.kisiListesi().okunmamis[aId];
    expect(satir(a, bId)).toMatchObject({ metin: 'Siz 👍 bıraktınız: ve aleyküm selam', giden: false });
    await bekle(() => satir(b, aId)?.metin === `${a.c.ben!.ad} 👍 bıraktı: ve aleyküm selam`, 'ifade satırı');
    expect(satir(b, aId)!.zaman).toBe((await b.c.mesaj.gecmis(aId)).at(-1)!.zaman);
    expect(b.c.kisiListesi().okunmamis[aId]).toBe(okunmamis);

    // İfade kaldırılınca satır son mesaja döner.
    await a.c.mesaj.ifadeBirak(bId, yanit.kayit.mesaj_id, '');
    expect(satir(a, bId)).toMatchObject({ metin: 've aleyküm selam', giden: false });
    await bekle(() => satir(b, aId)?.metin === 've aleyküm selam' && satir(b, aId)!.giden, 'ifadesiz satır');

    // Yeni mesaj ifadenin yerini alır.
    await a.c.mesaj.ifadeBirak(bId, yanit.kayit.mesaj_id, '❤️');
    await b.olay('mesaj_ifade', (o) => o.ifadeler.karsi === '❤️');
    await b.c.mesaj.mesajGonder(aId, 'sağ olun');
    await a.olay('mesaj', (o) => o.kayit.metin === 'sağ olun');
    expect(satir(b, aId)).toMatchObject({ metin: 'sağ olun', giden: true });
    expect(satir(a, bId)).toMatchObject({ metin: 'sağ olun', giden: false });
  });

  it('dosya şifreli gider, alıcıda aynı içerikle açılır', async () => {
    const [aId, bId] = [a.c.ben!.id, b.c.ben!.id];
    const kaynak = join(a.dizin, 'rapor.txt');
    await writeFile(kaynak, 'gizli rapor içeriği');
    await a.c.mesaj.dosyaGonder(bId, kaynak);
    const gelen = await b.olay('mesaj', (o) => o.kayit.dosya?.ad === 'rapor.txt');
    // Dosya anahtarı pencereye gitmez.
    expect(gelen.kayit).not.toHaveProperty('dosya_gizli');
    expect(await b.c.mesaj.dosyaAdi(aId, gelen.kayit.mesaj_id)).toBe('rapor.txt');
    const hedef = join(b.dizin, 'inen.txt');
    await b.c.mesaj.dosyaKaydet(aId, gelen.kayit.mesaj_id, hedef);
    expect(await readFile(hedef, 'utf8')).toBe('gizli rapor içeriği');
    // Fotoğraf olmayan dosya fotoğraf penceresinde açılmaz, Windows'ta açılmak üzere diske de çözülmez; yalnızca kullanıcının seçtiği yere kaydedilir.
    await expect(b.c.mesaj.fotografOku(aId, gelen.kayit.mesaj_id)).rejects.toThrow('fotoğraf değil');
    await expect(b.c.mesaj.fotografCoz(aId, gelen.kayit.mesaj_id, join(b.dizin, 'acilan'))).rejects.toThrow('fotoğraf değil');
    await expect(stat(join(b.dizin, 'acilan'))).rejects.toThrow();
  });

  /**
   * Verilen dosya adlarını ya da metinleri taşıyan mesajları iki tarafın geçmişinden kaldırır ("benden sil"): sonraki
   * testler a ile b'nin yazışmasını baştan sona karşılaştırır, aradaki deneme mesajları orada görünmemelidir.
   */
  async function yazismadanKaldir(icerikler: string[]) {
    for (const [x, karsi] of [
      [a, b.c.ben!.id],
      [b, a.c.ben!.id],
    ] as const)
      for (const m of await x.c.mesaj.gecmis(karsi)) if (icerikler.includes(m.dosya?.ad ?? m.metin ?? '')) await x.c.mesaj.mesajSil(karsi, m.mesaj_id);
  }

  it('fotoğraf önizlemesiyle gider; alıcıda fotoğraf penceresi için belleğe, "Windows’ta aç" için asıl adıyla diske çözülür; biçimi uymayan önizleme mesaja konmaz', async () => {
    const [aId, bId] = [a.c.ben!.id, b.c.ben!.id];
    const icerik = Buffer.from('fotoğraf yerine geçen baytlar');
    await writeFile(join(a.dizin, 'ev.jpg'), icerik);
    const onizleme = `/9j/${Buffer.from('küçültülmüş resim').toString('base64')}`;
    await a.c.mesaj.dosyaGonder(bId, join(a.dizin, 'ev.jpg'), { onizleme });
    const gelen = await b.olay('mesaj', (o) => o.kayit.dosya?.ad === 'ev.jpg');
    // Önizleme mesajla birlikte, uçtan uca şifreli gelir; balonda bu gösterilir.
    expect(gelen.kayit.dosya).toMatchObject({ ad: 'ev.jpg', boyut: icerik.length, onizleme });
    // Fotoğraf penceresi: içerik belleğe çözülür, diske yazılmaz.
    const bellekte = await b.c.mesaj.fotografOku(aId, gelen.kayit.mesaj_id);
    expect(bellekte.tur).toBe('image/jpeg');
    expect(Buffer.from(bellekte.veri).equals(icerik)).toBe(true);
    await expect(stat(join(b.dizin, 'acilan'))).rejects.toThrow();
    // "Windows'ta aç": kopya, verilen klasörde mesajın kendi alt klasörüne asıl adıyla çözülür.
    const dizin = join(b.dizin, 'acilan');
    const yol = await b.c.mesaj.fotografCoz(aId, gelen.kayit.mesaj_id, dizin);
    expect(yol).toBe(join(dizin, gelen.kayit.mesaj_id, 'ev.jpg'));
    expect((await readFile(yol)).equals(icerik)).toBe(true);
    // Kopya duruyorsa yeniden indirilmez; silindiyse (Köprü kilitlendi) yeniden çözülür.
    const indirmeler = () => istekler.filter((i) => i.url.includes('/api/dosya/')).length;
    const once = indirmeler();
    expect(await b.c.mesaj.fotografCoz(aId, gelen.kayit.mesaj_id, dizin)).toBe(yol);
    expect(indirmeler()).toBe(once);
    await rm(dizin, { recursive: true, force: true });
    expect((await readFile(await b.c.mesaj.fotografCoz(aId, gelen.kayit.mesaj_id, dizin))).equals(icerik)).toBe(true);
    expect(indirmeler()).toBe(once + 1);
    await rm(dizin, { recursive: true, force: true });

    // JPEG olmayan ya da sınırı aşan önizleme atılır; dosya yine gider, alıcıda adıyla görünür.
    await writeFile(join(a.dizin, 'ev2.jpg'), icerik);
    await a.c.mesaj.dosyaGonder(bId, join(a.dizin, 'ev2.jpg'), { onizleme: 'PHN2Zz48L3N2Zz4=' });
    const ikinci = await b.olay('mesaj', (o) => o.kayit.dosya?.ad === 'ev2.jpg');
    expect(ikinci.kayit.dosya).not.toHaveProperty('onizleme');
    await yazismadanKaldir(['ev.jpg', 'ev2.jpg']);
  });

  it('eklenen dosyalar sırayla, ardından açıklama gider; sıradaki dosya iptal edilebilir, ilerleme pencereye duyurulur', async () => {
    const [aId, bId] = [a.c.ben!.id, b.c.ben!.id];
    const dosya = async (ad: string) => {
      await writeFile(join(a.dizin, ad), `içerik: ${ad}`);
      return { id: randomUUID(), yol: join(a.dizin, ad), ad, boyut: (await stat(join(a.dizin, ad))).size };
    };
    const [bir, iki, uc] = [await dosya('bir.txt'), await dosya('iki.txt'), await dosya('uc.txt')];
    const once = b.olaylar.length;
    const is = a.c.mesaj.topluGonder(bId, [bir, iki, uc], 'belgeler ekte');
    // Sıraya alınan dosyalar hemen listededir; pencere onları buradan çizer.
    expect(a.c.mesaj.yuklemeListesi(bId).map((y) => [y.ad, y.durum])).toEqual([
      ['bir.txt', 'sirada'],
      ['iki.txt', 'sirada'],
      ['uc.txt', 'sirada'],
    ]);
    // Sırası gelmemiş dosya kuyruktan çıkarılır: gönderilmez.
    a.c.mesaj.yuklemeIptal(bId, iki.id);
    expect(a.c.mesaj.yuklemeListesi(bId).map((y) => y.ad)).toEqual(['bir.txt', 'uc.txt']);
    await is;
    expect(a.c.mesaj.yuklemeListesi(bId)).toEqual([]);
    await b.olay('mesaj', (o) => o.kayit.metin === 'belgeler ekte');
    const gelenler = b.olaylar.slice(once).flatMap((o) => (o.t === 'mesaj' && o.kisi_id === aId ? [o.kayit.dosya?.ad ?? o.kayit.metin] : []));
    expect(gelenler).toEqual(['bir.txt', 'uc.txt', 'belgeler ekte']);
    const duyurular = a.olaylar.flatMap((o) => (o.t === 'yuklemeler' && o.kisi_id === bId ? [o.liste] : []));
    expect(duyurular.some((l) => l.some((y) => y.durum === 'yukleniyor'))).toBe(true);
    expect(duyurular.at(-1)).toEqual([]);

    // Hiçbir dosya gitmediyse açıklama da gitmez: "ekte" diyen yazı eksiz kalmasın.
    const tek = await dosya('gitmeyen.txt');
    const iptalEdilen = a.c.mesaj.topluGonder(bId, [tek], 'bu yazı gitmemeli');
    a.c.mesaj.yuklemeIptal(bId, tek.id);
    await iptalEdilen;
    const kalan = (await a.c.mesaj.gecmis(bId)).map((m) => m.metin ?? m.dosya?.ad);
    expect(kalan).not.toContain('gitmeyen.txt');
    expect(kalan).not.toContain('bu yazı gitmemeli');
    await yazismadanKaldir(['bir.txt', 'uc.txt', 'belgeler ekte']);
  });

  it('grup mesajı üyelere ulaşır; herkes alınca tik ilerler', async () => {
    const [aId, bId] = [a.c.ben!.id, b.c.ben!.id];
    const g = await a.c.sunucu.grupOlustur('Ekip', [bId]);
    await b.olay('grup', (o) => o.grup_id === g.id);
    await a.c.mesaj.mesajGonder(-g.id, 'ekibe duyuru');
    const gelen = await b.olay('mesaj', (o) => o.kayit.metin === 'ekibe duyuru');
    expect(gelen).toMatchObject({ kisi_id: -g.id, kayit: { yon: 'gelen', gonderen: aId } });
    expect(b.bildirimler).toContain('Ekip');
    await a.olay('mesaj_durum', (o) => o.kisi_id === -g.id && o.mesaj_id === gelen.kayit.mesaj_id && o.durum === 'teslim');
    await b.c.mesaj.okundu(-g.id);
    await a.olay('mesaj_durum', (o) => o.kisi_id === -g.id && o.mesaj_id === gelen.kayit.mesaj_id && o.durum === 'okundu');

    await b.c.mesaj.ifadeBirak(-g.id, gelen.kayit.mesaj_id, '👍');
    await bekle(() => a.c.kisiListesi().ozetler[-g.id]?.metin === `${b.c.ben!.ad} 👍 bıraktı: ekibe duyuru`, 'grupta ifade satırı');
  });

  it('çoklu sohbete her üye kişi ekler; eklenen yalnızca sonraki mesajları alır; katılan ve ayrılan yazışmada kalıcı satır olur', async () => {
    const bilgiler = async (i: Istemci, id: number) => (await i.c.mesaj.gecmis(id)).filter((m) => m.yon === 'bilgi').map((m) => m.metin);
    const [aId, bId] = [a.c.ben!.id, b.c.ben!.id];
    const e = await uye(9, 'Ece');
    const g = await a.c.sunucu.grupOlustur('Yakacak listesi', [bId], true);
    await b.olay('grup', (o) => o.grup_id === g.id);
    await a.c.mesaj.mesajGonder(-g.id, 'ikimiz arasında');
    await b.olay('mesaj', (o) => o.kayit.metin === 'ikimiz arasında');

    // Sohbeti açan Ayşe'dir; kişiyi Burak ekler.
    await b.c.sunucu.grupUyeEkle(g.id, e.c.ben!.id);
    await e.olay('grup', (o) => o.grup_id === g.id);
    // Ayşe'nin programı üye değişikliğini öğrenince sonraki mesajı Ece'ye de şifreler (ilk haber sohbet açılırken gelmişti).
    await bekle(() => a.olaylar.filter((o) => o.t === 'grup' && o.grup_id === g.id).length >= 2, 'üye eklendi haberi');
    const ece = `${e.c.ben!.ad} ${e.c.ben!.soyad}`;
    await bekle(async () => (await bilgiler(a, -g.id)).length > 0 && (await bilgiler(b, -g.id)).length > 0, 'katıldı satırı');
    expect(await bilgiler(a, -g.id)).toEqual([`${ece} sohbete katıldı`]);
    expect(await bilgiler(b, -g.id)).toEqual([`${ece} sohbete katıldı`]);
    await a.c.mesaj.mesajGonder(-g.id, 'üçümüze');
    const gelen = await e.olay('mesaj', (o) => o.kayit.metin === 'üçümüze');
    expect(gelen).toMatchObject({ kisi_id: -g.id, kayit: { yon: 'gelen', gonderen: aId } });
    expect((await e.c.mesaj.gecmis(-g.id)).map((m) => m.metin)).toEqual(['üçümüze']);
    expect(e.c.kisiListesi().gruplar.find((x) => x.id === g.id)).toMatchObject({ coklu: true, yonetici: false, uye_sayisi: 3 });

    // Bağlantı yokken çıkılamaz ve nedeni söylenir: sessizce geçilseydi kişi çıktığını sanırdı, sohbet sürerdi.
    e.durdur();
    await bekle(() => !e.c.bagli, 'bağlantı kesildi');
    await expect(e.c.cokluSohbettenCik(-g.id)).rejects.toThrow('sunucuya bağlı');
    // Bağlıyken çıkar; yinelenen istek hata vermez.
    const uyeSayisi = () => a.c.kisiListesi().gruplar.find((x) => x.id === g.id)?.uye_sayisi;
    expect(uyeSayisi()).toBe(3);
    await b.c.cokluSohbettenCik(-g.id);
    await bekle(() => uyeSayisi() === 2, 'üye çıktı');
    await bekle(() => !b.c.kisiListesi().gruplar.some((x) => x.id === g.id), 'çıkılan sohbet');
    await b.c.cokluSohbettenCik(-g.id);
    const burak = `${b.c.ben!.ad} ${b.c.ben!.soyad}`;
    await bekle(async () => (await bilgiler(a, -g.id)).length === 2, 'ayrıldı satırı');
    expect(await bilgiler(a, -g.id)).toEqual([`${ece} sohbete katıldı`, `${burak} sohbetten ayrıldı`]);

    // Bu sırada programı kapalı olan Ece, açınca öğrenir; bir sonraki açılışta yinelenmez. Çıkanın adı sorulunca alınır.
    let ece2 = await istemci(e.dizin);
    for (let i = 0; i < 2; i++) {
      await ece2.c.pinGir(PIN);
      await hazir(ece2);
      await bekle(async () => (await bilgiler(ece2, -g.id)).length > 0, 'kapalıyken ayrılan');
      // Kuyruk ve saklama bitsin: ikinci açılış, birincinin öğrendiği üyelerle başlar.
      await ic(ece2).sirala('test: bekleme', async () => {});
      expect(await bilgiler(ece2, -g.id)).toEqual([`${burak} sohbetten ayrıldı`]);
      expect(await ece2.c.kisiGetir(bId)).toMatchObject({ ad: b.c.ben!.ad, soyad: b.c.ben!.soyad });
      await (ece2.c as unknown as { listeSaklama: Promise<void> }).listeSaklama;
      ece2.durdur();
      if (i === 0) ece2 = await istemci(e.dizin);
    }
  });

  it('üyeliği biten grubun yazışması listede adıyla kalır, program yeniden açılınca da durur; silinince düşer', async () => {
    const f = await uye(10, 'Filiz');
    const fId = f.c.ben!.id;
    const g = await a.c.sunucu.grupOlustur('Nöbet listesi', [fId]);
    await f.olay('grup', (o) => o.grup_id === g.id);
    await a.c.mesaj.mesajGonder(-g.id, 'cuma nöbeti sende');
    await f.olay('mesaj', (o) => o.kayit.metin === 'cuma nöbeti sende');
    expect(f.c.kisiListesi().eskiGruplar).toEqual([]);
    expect(await f.c.eskiGrup(g.id)).toBeNull();

    // Yönetici üyeyi çıkarır: grup üyenin listesinden düşmez, "eski" olur; yazışma ve yazanın adı okunur.
    await a.c.sunucu.grupUyeCikar(g.id, fId);
    await bekle(() => f.c.kisiListesi().eskiGruplar.length > 0, 'eski grup');
    const eski = () => f.c.kisiListesi().eskiGruplar.map((x) => ({ id: x.id, ad: x.ad }));
    expect(eski()).toEqual([{ id: g.id, ad: 'Nöbet listesi' }]);
    expect(f.c.kisiListesi().gruplar.some((x) => x.id === g.id)).toBe(false);
    expect(await f.c.eskiGrup(g.id)).toMatchObject({ ad: 'Nöbet listesi', uyeler: [{ id: a.c.ben!.id, ad: 'Ayşe' }] });
    expect((await f.c.mesaj.gecmis(-g.id)).map((m) => m.metin)).toEqual(['cuma nöbeti sende']);
    // Üyesi olanın gözünde grup eski değildir.
    expect(a.c.kisiListesi().eskiGruplar).toEqual([]);

    // Grubun adını artık sunucu vermez; program yeniden açılınca bilgisayarda saklanan listeden okunur.
    // Çıkarılma haberi (ikinci grup olayı) liste saklandıktan sonra yayılır.
    await bekle(() => f.olaylar.filter((o) => o.t === 'grup' && o.grup_id === g.id).length >= 2, 'çıkarılma haberi');
    f.durdur();
    const f2 = await istemci(f.dizin);
    expect(await f2.c.pinGir(PIN)).toEqual({ ok: true });
    await hazir(f2);
    expect(f2.c.kisiListesi().eskiGruplar.map((x) => ({ id: x.id, ad: x.ad }))).toEqual([{ id: g.id, ad: 'Nöbet listesi' }]);
    expect(await f2.c.eskiGrup(g.id)).toMatchObject({ ad: 'Nöbet listesi', uyeler: [{ ad: 'Ayşe' }] });

    await f2.c.mesaj.sohbetSil(-g.id);
    expect(f2.c.kisiListesi().eskiGruplar).toEqual([]);
    expect(await f2.c.eskiGrup(g.id)).toBeNull();
  });

  it('çevrimdışıyken gönderilen mesaj bağlanınca gelir; program yeniden açılınca geçmiş durur', async () => {
    const [aId, bId] = [a.c.ben!.id, b.c.ben!.id];
    b.durdur();
    await a.c.mesaj.mesajGonder(bId, 'yokken yazdım');
    // Burak'ın programı kapanıp yeniden açılır: PIN sorulur, geçmiş yerinde durur, bekleyen mesaj gelir.
    const b2 = await istemci(b.dizin);
    expect(b2.c.asama).toBe('kilitli');
    expect(await b2.c.pinGir('7393')).toMatchObject({ ok: false, kaldirildi: false });
    expect(await b2.c.pinGir(PIN)).toEqual({ ok: true });
    // PIN değiştirme: yanlış mevcut PIN hakka sayılır, uygunsuz yeni PIN hak yemeden reddedilir; sonra eski PIN'e dönülür.
    expect(await b2.c.pinDegistir('7393', '7392')).toMatchObject({ ok: false, kaldirildi: false });
    await expect(b2.c.pinDegistir(PIN, '1234')).rejects.toThrow('ardışık');
    expect(await b2.c.pinDegistir(PIN)).toEqual({ ok: true });
    expect(await b2.c.pinDegistir(PIN, '7392')).toEqual({ ok: true });
    expect(await b2.c.pinDegistir(PIN)).toMatchObject({ ok: false });
    expect(await b2.c.pinDegistir('7392', PIN)).toEqual({ ok: true });
    await hazir(b2);
    await b2.olay('mesaj', (o) => o.kayit.metin === 'yokken yazdım');
    const gecmis = await b2.c.mesaj.gecmis(aId);
    expect(gecmis.map((m) => m.metin ?? m.dosya?.ad)).toEqual(['selam', 've aleyküm selam', 'sağ olun', 'rapor.txt', 'yokken yazdım']);
    b = b2;
  });

  it('okunmamış sayısı program yeniden açılınca kaybolmaz; okununca sıfırlanır ve öyle kalır', async () => {
    // Sayı yalnızca bellekte dururken her yeniden başlatmada (her güncellemede, bütün bilgisayarlarda) sıfırlanıyordu.
    const [gonderen, alan] = [await uye(16, 'Gönderen'), await uye(17, 'Alan')];
    const [gId, alanId] = [gonderen.c.ben!.id, alan.c.ben!.id];
    await gonderen.c.mesaj.mesajGonder(alanId, 'bir');
    await gonderen.c.mesaj.mesajGonder(alanId, 'iki');
    await alan.olay('mesaj', (o) => o.kayit.metin === 'iki');
    expect(alan.c.kisiListesi().okunmamis).toEqual({ [gId]: 2 });
    alan.durdur();

    // Program yeniden açılır: sayı PIN beklenirken de bilinir (kilit ekranı gösterir), PIN'den sonra da durur.
    const alan2 = await istemci(alan.dizin);
    expect(alan2.c.asama).toBe('kilitli');
    expect(alan2.c.kisiListesi().okunmamis).toEqual({ [gId]: 2 });
    expect((await alan2.c.kilitBilgisi(15)).mesaj).toBe(2);
    expect(await alan2.c.pinGir(PIN)).toEqual({ ok: true });
    await hazir(alan2);
    expect(alan2.c.kisiListesi().okunmamis).toEqual({ [gId]: 2 });

    // Engellenen kişinin satırı listeden kalkar: sayısı da (görev çubuğunda) kalmaz, engel kalkınca geri gelir.
    await alan2.c.engelle(gId);
    expect(alan2.c.kisiListesi().okunmamis).toEqual({});
    await alan2.c.engelKaldir(gId);
    expect(alan2.c.kisiListesi().okunmamis).toEqual({ [gId]: 2 });

    // Okunan sohbetin sayısı sıfırlanır; yeniden açılınca geri gelmez.
    await alan2.c.mesaj.okundu(gId);
    expect(alan2.c.kisiListesi().okunmamis).toEqual({});
    alan2.durdur();
    const alan3 = await istemci(alan.dizin);
    expect(alan3.c.kisiListesi().okunmamis).toEqual({});
    alan3.durdur();
    gonderen.durdur();
  });

  it('oturum açılırken gelen ikinci açma isteği aynı açılışı bekler: ikinci bağlantı kurulmaz', async () => {
    // Program açılırken oturum arka planda açılır; kullanıcı o sırada PIN girerse ikinci bir oturum açılıyordu (denetim,
    // T-ANA-02): iki bağlantı birbirini düşürüyor, iki Signal deposu aynı dosyaya yazıyordu.
    const x = await uye(18, 'Acele');
    const ic2 = x.c as unknown as { oturum: unknown; oturumuAc(): Promise<void> };
    x.durdur();
    ic2.oturum = null;
    const kopmalar = () => x.olaylar.filter((o) => o.t === 'baglanti' && !o.bagli).length;
    const once = kopmalar();
    const [birinci, ikinci] = [ic2.oturumuAc(), ic2.oturumuAc()];
    expect(ikinci).toBe(birinci);
    await birinci;
    await bekle(() => x.olaylar.filter((o) => o.t === 'baglanti' && o.bagli).length >= 2 || undefined, 'yeniden bağlandı');
    // İkinci bir bağlantı olsaydı sunucu ilkini kapatır, program koptuğunu bildirirdi.
    await new Promise((r) => setTimeout(r, 600));
    expect(kopmalar()).toBe(once);
    x.durdur();
  });

  it('sunucuya ulaşılamadan açılınca profil, kişiler ve sohbetler saklı listeden gelir', async () => {
    const [aId, bId] = [a.c.ben!.id, b.c.ben!.id];
    await bekle(() => readFile(join(b.dizin, 'liste.bin')).catch(() => null), 'saklı liste');
    b.durdur();
    agBozuk = () => true;
    try {
      const b3 = await istemci(b.dizin);
      expect(await b3.c.pinGir(PIN)).toEqual({ ok: true });
      // Sunucudan hiçbir yanıt alınmadı: her şey diskten.
      expect(b3.c.ben?.id).toBe(bId);
      const l = b3.c.kisiListesi();
      expect(l.sohbetler).toContain(aId);
      expect(l.ozetler[aId]?.metin).toBe('yokken yazdım');
      expect(l.kisiler.find((k) => k.id === aId)).toMatchObject({ ad: a.c.ben!.ad, durum: 'cevrimdisi' });
      b3.durdur();
    } finally {
      agBozuk = () => false;
    }
    const b4 = await istemci(b.dizin);
    await b4.c.pinGir(PIN);
    await hazir(b4);
    // Bağlanınca liste sunucudan yenilenir: Ali'nin gerçek durumu gelir.
    await bekle(() => b4.c.kisiListesi().kisiler.find((k) => k.id === aId)?.durum === 'cevrimici', 'güncel durum');
    b = b4;
  });

  it('yeni cihaz onaylanır, geçmiş ona aktarılır, sonraki mesajlar iki cihaza da gelir', async () => {
    const [aId, bId] = [a.c.ben!.id, b.c.ben!.id];
    const a2 = await istemci();
    await a2.c.katil({ tc: tc(1), ad: 'Ayşe', soyad: 'Deneme', unvan: 'Büro Görevlisi', vakif_id: vakifId });
    expect(a2.c.asama).toBe('onay_bekliyor');
    const istek = await bekle(async () => (await a.c.sunucu.cihazIstekleri())[0], 'cihaz isteği');
    expect(istek.kod).toBe(a2.c.bekleme()?.kod);
    // Onay PIN ister: yanlış PIN'de istek bekler, yeni cihaz onaylanmaz.
    expect(await a.c.cihazOnayla(istek.id, false, '7393')).toMatchObject({ ok: false, kaldirildi: false });
    expect((await a.c.sunucu.cihazIstekleri()).map((x) => x.id)).toEqual([istek.id]);
    expect(a2.c.asama).toBe('onay_bekliyor');
    expect(await a.c.cihazOnayla(istek.id, false, PIN)).toEqual({ ok: true });
    await bekle(() => a2.c.asama === 'pin_olustur', 'onay');
    await a2.c.pinOlustur(PIN);
    await hazir(a2);
    await bekle(() => a2.bildirimler.includes('Mesaj geçmişiniz aktarıldı'), 'geçmiş aktarımı');
    // Onayı bu bilgisayardan PIN ile verdim: "yeni bilgisayar eklendi" diye uyarılmam.
    await bekle(() => a.c.mesaj.anahtarlar.cihazlar(aId)?.length === 2, 'onaylayan yeni cihazı öğrendi');
    expect(a.c.mesaj.anahtarlar.yeniCihazlar()).toEqual([]);
    expect(a.bildirimler).not.toContain('Yeni bilgisayar');
    expect((await a2.c.mesaj.gecmis(bId)).map((m) => m.metin ?? m.dosya?.ad)).toEqual(['selam', 've aleyküm selam', 'sağ olun', 'rapor.txt', 'yokken yazdım']);
    // Sohbetler yeni bilgisayarda da son yazışılan önce sıralanır (tersine dönmez). Dosyalar da bu sırayla yazılmıştır;
    // art arda yazılan iki dosyanın zamanı aynı olabilir (Windows'un saat adımı).
    const sira = a.c.kisiListesi().sohbetler;
    expect(sira.length).toBeGreaterThan(1);
    expect(a2.c.kisiListesi().sohbetler).toEqual(sira);
    const zamanlar = await Promise.all(sira.map(async (id) => (await stat(join(a2.dizin, 'gecmis', `${id}.log`))).mtimeMs));
    expect(zamanlar).toEqual([...zamanlar].sort((x, y) => y - x));

    // Burak, Ayşe'nin yeni cihazını öğrenir (sohbete bilgi satırı düşer) ve mesajı iki cihaza da şifreler.
    await b.olay('mesaj', (o) => o.kayit.yon === 'bilgi' && o.kisi_id === aId);
    await b.c.mesaj.mesajGonder(aId, 'iki cihaza');
    await a.olay('mesaj', (o) => o.kayit.metin === 'iki cihaza');
    await a2.olay('mesaj', (o) => o.kayit.metin === 'iki cihaza');
    // Ayşe'nin bir cihazından yazdığı, diğer cihazında "giden" olarak görünür.
    await a2.c.mesaj.mesajGonder(bId, 'yeni cihazdan');
    const kendi = await a.olay('mesaj', (o) => o.kayit.metin === 'yeni cihazdan');
    expect(kendi).toMatchObject({ kisi_id: bId, kayit: { yon: 'giden' } });
    await b.olay('mesaj', (o) => o.kayit.metin === 'yeni cihazdan');
  });

  it('Signal oturumu bozulursa alıcı oturumu sıfırlar, gönderen mesajı yeniden gönderir', async () => {
    const [aId, bId] = [a.c.ben!.id, b.c.ben!.id];
    // Burak'ın Ali'nin cihazıyla oturumu kayboldu (bozuk durum dosyası gibi): Ali'nin mesajı artık çözülemez.
    const signal = (b.c as unknown as { oturum: { mesaj: { b: { signal: { oturumSil(k: number, c: number): Promise<void>; oturumVar(k: number, c: number): boolean } } } } }).oturum.mesaj.b.signal;
    const benimCihaz = (a.c as unknown as { kimlik: { cihaz_id: number } }).kimlik.cihaz_id;
    await signal.oturumSil(aId, benimCihaz);
    await a.c.mesaj.mesajGonder(bId, 'onarımdan sonra da ulaşır');
    await b.olay('mesaj', (o) => o.kayit.metin === 'onarımdan sonra da ulaşır');
    expect(signal.oturumVar(aId, benimCihaz)).toBe(true);
    // Mesaj bir kez kaydedildi; sonraki mesajlar yeni oturumla doğrudan gelir.
    await a.c.mesaj.mesajGonder(bId, 'yeni oturum');
    await b.olay('mesaj', (o) => o.kayit.metin === 'yeni oturum');
    expect((await b.c.mesaj.gecmis(aId)).filter((m) => m.metin === 'onarımdan sonra da ulaşır')).toHaveLength(1);
  });

  it('gönderenin anahtarı geçici olarak alınamazsa mesaj kaybolmaz, sonra işlenir', async () => {
    const c = await uye(7, 'Cem');
    const [aId, cId] = [a.c.ben!.id, c.c.ben!.id];
    await bekle(() => c.c.mesaj.anahtarlar.cihazlar(cId), 'kendi anahtarları');
    // Yeniden başlatılmış gibi: karşı cihazların anahtarları yalnızca bellekte tutulur.
    a.c.mesaj.anahtarlar.temizle();
    let deneme = 0;
    agBozuk = (url) => url.endsWith(`/api/anahtarlar/${cId}`) && ++deneme > 0;
    const gercek = globalThis.setTimeout;
    const zamanla = vi
      .spyOn(globalThis, 'setTimeout')
      .mockImplementation(((f: () => void, ms?: number) => gercek(f, ms === 20_000 ? 50 : ms)) as typeof setTimeout);
    try {
      await c.c.mesaj.mesajGonder(aId, 'kaybolma');
      await bekle(() => deneme >= 2, 'yeniden deneme');
      expect((await a.c.mesaj.gecmis(cId)).some((m) => m.metin === 'kaybolma')).toBe(false);
      agBozuk = () => false;
      await a.olay('mesaj', (o) => o.kayit.metin === 'kaybolma');
    } finally {
      agBozuk = () => false;
      zamanla.mockRestore();
    }
  });

  it('indirme başarısız olursa üzerine yazılacak mevcut dosya silinmez', async () => {
    const aId = a.c.ben!.id;
    const kayit = (await b.c.mesaj.gecmis(aId)).find((m) => m.dosya?.ad === 'rapor.txt')!;
    const hedef = join(b.dizin, 'mevcut.txt');
    await writeFile(hedef, 'eski içerik');
    agBozuk = (url) => url.includes('/api/dosya/');
    try {
      await expect(b.c.mesaj.dosyaKaydet(aId, kayit.mesaj_id, hedef)).rejects.toThrow();
    } finally {
      agBozuk = () => false;
    }
    expect(await readFile(hedef, 'utf8')).toBe('eski içerik');
  });

  it('sunucuda olmayan dosya indirilirken neden yalnızca süreye bağlanmaz: gönderen silmiş de olabilir', async () => {
    const [aId, bId] = [a.c.ben!.id, b.c.ben!.id];
    const kaynak = join(a.dizin, 'yok-olan.txt');
    await writeFile(kaynak, 'içerik');
    await a.c.mesaj.dosyaGonder(bId, kaynak);
    const m = await b.olay('mesaj', (o) => o.kayit.dosya?.ad === 'yok-olan.txt');
    await db.query('DELETE FROM dosya WHERE id = $1', [m.kayit.dosya!.dosya_id]);
    await expect(b.c.mesaj.dosyaKaydet(aId, m.kayit.mesaj_id, join(b.dizin, 'yok.txt'))).rejects.toThrow('Dosya sunucuda artık yok (30 gün dolmuş ya da gönderen silmiş)');
  });

  it('herkesten silme alıcıya ve kendi diğer bilgisayarıma ulaşır; dosyanın sunucudaki kopyası hemen silinir', async () => {
    const [aId, bId] = [a.c.ben!.id, b.c.ben!.id];
    // Ayşe'nin yeni cihaz testinde açılan ikinci bilgisayarı.
    const a2 = istemciler.find((i) => i !== a && i.c.ben?.id === aId)!;
    await a.c.mesaj.mesajGonder(bId, 'yanlış kişiye');
    const gelen = await b.olay('mesaj', (o) => o.kayit.metin === 'yanlış kişiye');
    const id = gelen.kayit.mesaj_id;
    await a2.olay('mesaj', (o) => o.kayit.mesaj_id === id);
    // Burak mesajı yanıtlamıştı: alıntıdaki özet de silinir.
    await b.c.mesaj.mesajGonder(aId, 'hangi kişi?', id);
    await a.olay('mesaj', (o) => o.kayit.metin === 'hangi kişi?');
    // Kimse başkasının mesajını herkesten silemez.
    await expect(b.c.mesaj.herkestenSil(aId, id)).rejects.toThrow('herkesten silinemez');

    await a.c.mesaj.herkestenSil(bId, id);
    await b.olay('mesaj_silindi', (o) => o.mesaj_id === id && o.herkesten);
    await a2.olay('mesaj_silindi', (o) => o.mesaj_id === id && o.herkesten);
    const bGecmis = await b.c.mesaj.gecmis(aId);
    expect(bGecmis.find((m) => m.mesaj_id === id)).toEqual({ mesaj_id: id, yon: 'gelen', zaman: gelen.kayit.zaman, durum: expect.any(String), silindi: true });
    expect(bGecmis.find((m) => m.metin === 'hangi kişi?')?.yanit).toMatchObject({ mesaj_id: id, ozet: '' });
    expect((await a2.c.mesaj.gecmis(bId)).find((m) => m.mesaj_id === id)).toMatchObject({ yon: 'giden', silindi: true });
    expect((await a2.c.mesaj.gecmis(bId)).find((m) => m.mesaj_id === id)).not.toHaveProperty('metin');
    // Silinen mesaj yanıtlanınca alıntısız gider.
    await b.c.mesaj.mesajGonder(aId, 'tamam', id);
    expect((await a.olay('mesaj', (o) => o.kayit.metin === 'tamam')).kayit).not.toHaveProperty('yanit');

    // Dosya: sunucudaki şifreli kopya hemen silinir.
    const kaynak = join(a.dizin, 'yanlis.txt');
    await writeFile(kaynak, 'yanlış dosya');
    await a.c.mesaj.dosyaGonder(bId, kaynak);
    const dosya = await b.olay('mesaj', (o) => o.kayit.dosya?.ad === 'yanlis.txt');
    const dosyaId = dosya.kayit.dosya!.dosya_id;
    expect((await db.query('SELECT 1 FROM dosya WHERE id = $1', [dosyaId])).rows).toHaveLength(1);
    await a.c.mesaj.herkestenSil(bId, dosya.kayit.mesaj_id);
    expect((await db.query('SELECT 1 FROM dosya WHERE id = $1', [dosyaId])).rows).toHaveLength(0);
    await b.olay('mesaj_silindi', (o) => o.mesaj_id === dosya.kayit.mesaj_id);
    await expect(b.c.mesaj.dosyaKaydet(aId, dosya.kayit.mesaj_id, join(b.dizin, 'x.txt'))).rejects.toThrow();

    // 24 saati geçen mesaj herkesten silinmez.
    await a.c.mesaj.mesajGonder(bId, 'eski mesaj');
    const eski = await b.olay('mesaj', (o) => o.kayit.metin === 'eski mesaj');
    const saat = vi.spyOn(Date, 'now').mockReturnValue(Date.parse(eski.kayit.zaman) + SILME_SURESI_MS + 60_000);
    try {
      await expect(a.c.mesaj.herkestenSil(bId, eski.kayit.mesaj_id)).rejects.toThrow('24 saat');
    } finally {
      saat.mockRestore();
    }
  });

  it('benden silinen mesaj yalnızca bu bilgisayardan kalkar, liste özeti önceki mesaja döner', async () => {
    const [aId, bId] = [a.c.ben!.id, b.c.ben!.id];
    await a.c.mesaj.mesajGonder(bId, 'bende kalsın');
    const gelen = await b.olay('mesaj', (o) => o.kayit.metin === 'bende kalsın');
    expect(b.c.kisiListesi().ozetler[aId]?.metin).toBe('bende kalsın');
    await b.c.mesaj.mesajSil(aId, gelen.kayit.mesaj_id);
    await b.olay('mesaj_silindi', (o) => o.mesaj_id === gelen.kayit.mesaj_id && !o.herkesten);
    expect((await b.c.mesaj.gecmis(aId)).some((m) => m.mesaj_id === gelen.kayit.mesaj_id)).toBe(false);
    expect(b.c.kisiListesi().ozetler[aId]?.metin).toBe('eski mesaj');
    expect((await a.c.mesaj.gecmis(bId)).some((m) => m.mesaj_id === gelen.kayit.mesaj_id)).toBe(true);
  });

  it('iletilen metin ve dosya "İletildi" olarak gider; dosya yeniden yüklenmez, asıl silinse de iletilen iner', async () => {
    const [aId, bId] = [a.c.ben!.id, b.c.ben!.id];
    const d = await uye(8, 'Deniz');
    const dId = d.c.ben!.id;
    const ekip = b.c.kisiListesi().gruplar.find((g) => g.ad === 'Ekip')!;
    const kaynak = join(a.dizin, 'iletilecek.txt');
    await writeFile(kaynak, 'iletilecek içerik');
    await a.c.mesaj.dosyaGonder(bId, kaynak);
    const asil = await b.olay('mesaj', (o) => o.kayit.dosya?.ad === 'iletilecek.txt');

    await expect(b.c.mesaj.mesajIlet(aId, asil.kayit.mesaj_id, [])).rejects.toThrow('en çok');
    await expect(b.c.mesaj.mesajIlet(aId, asil.kayit.mesaj_id, [bId])).rejects.toThrow('Kendinize');
    await b.c.mesaj.mesajIlet(aId, asil.kayit.mesaj_id, [dId]);
    const iletilen = await d.olay('mesaj', (o) => o.kayit.dosya?.ad === 'iletilecek.txt');
    expect(iletilen).toMatchObject({ kisi_id: bId, kayit: { yon: 'gelen', iletildi: true } });
    // Sunucuda yeni bir kopya: iletenin kotasına sayılır.
    const kopyaId = iletilen.kayit.dosya!.dosya_id;
    expect(kopyaId).not.toBe(asil.kayit.dosya!.dosya_id);
    expect((await db.query<{ sahip_id: number }>('SELECT sahip_id FROM dosya WHERE id = $1', [kopyaId])).rows).toEqual([{ sahip_id: bId }]);
    // Ayşe asıl dosyayı herkesten siler; iletilen kopya yine iner.
    await a.c.mesaj.herkestenSil(bId, asil.kayit.mesaj_id);
    const hedef = join(d.dizin, 'inen.txt');
    await d.c.mesaj.dosyaKaydet(bId, iletilen.kayit.mesaj_id, hedef);
    expect(await readFile(hedef, 'utf8')).toBe('iletilecek içerik');
    // Asıl silindikten sonra o dosya iletilemez.
    await b.olay('mesaj_silindi', (o) => o.mesaj_id === asil.kayit.mesaj_id);
    await expect(b.c.mesaj.mesajIlet(aId, asil.kayit.mesaj_id, [dId])).rejects.toThrow('iletilemez');

    // Metin birden çok sohbete (kişi ve grup) gider.
    const metin = (await b.c.mesaj.gecmis(aId)).find((m) => m.metin === 'eski mesaj')!;
    await b.c.mesaj.mesajIlet(aId, metin.mesaj_id, [dId, -ekip.id]);
    expect((await d.olay('mesaj', (o) => o.kayit.metin === 'eski mesaj')).kayit).toMatchObject({ yon: 'gelen', iletildi: true });
    const grupta = await a.olay('mesaj', (o) => o.kisi_id === -ekip.id && o.kayit.metin === 'eski mesaj');
    expect(grupta.kayit).toMatchObject({ yon: 'gelen', gonderen: bId, iletildi: true });
    expect((await b.c.mesaj.gecmis(dId)).map((m) => [m.yon, m.iletildi, m.metin ?? m.dosya?.ad])).toEqual([
      ['giden', true, 'iletilecek.txt'],
      ['giden', true, 'eski mesaj'],
    ]);
  });

  it('sessize alınan sohbet bildirim çıkarmaz, okunmamış sayısı yine artar; ayar program yeniden açılınca korunur', async () => {
    const [aId, bId] = [a.c.ben!.id, b.c.ben!.id];
    await b.c.sessizeAl(aId, true);
    await b.olay('kisiler', (o) => o.sessiz.includes(aId));
    const bildirim = b.bildirimler.length;
    const okunmamis = b.c.kisiListesi().okunmamis[aId] ?? 0;
    await a.c.mesaj.mesajGonder(bId, 'sessizde');
    await b.olay('mesaj', (o) => o.kayit.metin === 'sessizde');
    // Bildirim, mesaj olayıyla aynı adımda çıkardı: olay geldiyse karar verilmiştir.
    expect(b.bildirimler.length).toBe(bildirim);
    expect(b.c.kisiListesi().okunmamis[aId]).toBe(okunmamis + 1);

    // Program yeniden açılınca sohbet sessizde kalır; sesi açınca bildirim yine gelir.
    b.durdur();
    const b5 = await istemci(b.dizin);
    await b5.c.pinGir(PIN);
    await hazir(b5);
    b = b5;
    expect(b.c.kisiListesi().sessiz).toEqual([aId]);
    await b.c.sessizeAl(aId, false);
    expect(b.c.kisiListesi().sessiz).toEqual([]);
    await a.c.mesaj.mesajGonder(bId, 'sesli');
    await b.olay('mesaj', (o) => o.kayit.metin === 'sesli');
    await bekle(() => b.bildirimler.includes('Ayşe DENEME'), 'bildirim');
  });

  it('birikmiş zarflar tek partide işlenir: sıra korunur, hepsi tek mesajla onaylanır, sohbet başına tek bildirim çıkar', async () => {
    const [aId, bId] = [a.c.ben!.id, b.c.ben!.id];
    const N = 12;
    // Bildirimdeki sayı sohbetin okunmamışlarıdır; önceki testlerden kalan okunmamışlar yeniden açılışta da sayılır.
    const onceki = b.c.kisiListesi().okunmamis[aId] ?? 0;
    b.durdur();
    const metinler = Array.from({ length: N }, (_, n) => `birikmiş ${n}`);
    for (const m of metinler) await a.c.mesaj.mesajGonder(bId, m);
    const mesajlar = await Promise.all(metinler.map((m) => mesajKimligi(a, bId, m)));
    const b6 = await istemci(b.dizin);
    // Program PIN beklerken de bağlanır. Zarfların hepsi gelene kadar kuyruk bekletilir: açılıştaki birikim gibi tek
    // partide toplanırlar. Kuyruk ve izleyiciler bağlantı kurulmadan (araya bekleme girmeden) hazırlanır.
    const birak = kuyruguBeklet(b6);
    const onaylar = onaylariIzle(b6);
    const gelenler = gelenleriIzle(b6);
    await b6.c.pinGir(PIN);
    await bekle(() => mesajlar.every((id) => gelenZarf(gelenler, id)), 'zarflar geldi');
    const zarflar = mesajlar.map((id) => gelenZarf(gelenler, id)!);
    birak();
    await bekle(() => onaylar.flat().includes(zarflar.at(-1)!), 'onay');
    // Bu sırada gelen başka zarflar (ör. teslim bilgisi) aynı onayda olabilir; birikmiş mesajların hepsi tek onaydadır.
    expect(onaylar.filter((o) => o.some((id) => zarflar.includes(id)))).toEqual([expect.arrayContaining(zarflar)]);
    await bekle(async () => !(await zarfBekliyor(zarflar[0]!)), 'sunucu zarfları sildi');
    expect(b6.olaylar.flatMap((o) => (o.t === 'mesaj' && o.kayit.metin?.startsWith('birikmiş') ? [o.kayit.metin] : []))).toEqual(metinler);
    expect(b6.bildirimler.filter((x) => x === 'Ayşe DENEME')).toHaveLength(1);
    expect(b6.bildirimMetinleri).toContain(`${onceki + N} yeni mesaj — birikmiş ${N - 1}`);
    expect(b6.c.kisiListesi().okunmamis[aId]).toBeGreaterThanOrEqual(onceki + N);
    await hazir(b6);
    b = b6;
  });

  it('zarfların arasına giren sunucu mesajı sırasını korur: zarflar onu atlayıp tek partide birleşmez', async () => {
    const [aId, bId] = [a.c.ben!.id, b.c.ben!.id];
    const onaylar = onaylariIzle(b);
    const gelenler = gelenleriIzle(b);
    const birak = kuyruguBeklet(b);
    await a.c.mesaj.mesajGonder(bId, 'durumdan önce');
    const once = await bekle(async () => gelenZarf(gelenler, await mesajKimligi(a, bId, 'durumdan önce')), 'ilk zarf');
    a.c.durumAyarla('mesgul', 'toplantıdayım');
    await bekle(() => gelenler.some((m) => m.t === 'durum'), 'durum mesajı');
    await a.c.mesaj.mesajGonder(bId, 'durumdan sonra');
    const sonra = await bekle(async () => gelenZarf(gelenler, await mesajKimligi(a, bId, 'durumdan sonra')), 'ikinci zarf');
    birak();
    await bekle(() => onaylar.flat().includes(sonra), 'onay');
    // Aradaki durum mesajı partiyi kapattı: iki zarf ayrı partilerde işlendi, ayrı onaylandı.
    expect(onaylar.find((o) => o.includes(once))).not.toContain(sonra);
    expect(b.c.kisiListesi().kisiler.find((k) => k.id === aId)).toMatchObject({ durum: 'mesgul', durum_mesaji: 'toplantıdayım' });
    a.c.durumAyarla('cevrimici', '');
    await bekle(() => b.c.kisiListesi().kisiler.find((k) => k.id === aId)?.durum === 'cevrimici', 'durum geri döndü');
  });

  it('Signal durumu diske yazılamadan kapanan program mesajı kaybetmez: zarf onaylanmaz, yeniden gelir, geçmişe bir kez yazılır', async () => {
    const [aId, bId] = [a.c.ben!.id, b.c.ben!.id];
    const onaylar = onaylariIzle(b);
    const gelenler = gelenleriIzle(b);
    // Disk dolu gibi: durum bellekte ilerler ama diske yazılamaz (parti içindeki ertelenmiş yazma istekleri etkilenmez).
    const signal = (b.c as unknown as { oturum: { mesaj: { b: { signal: { ertelenen: unknown; kaydet(): Promise<void> } } } } }).oturum.mesaj.b.signal;
    const asil = signal.kaydet.bind(signal);
    signal.kaydet = () => (signal.ertelenen ? asil() : Promise.reject(new Error('disk dolu')));
    await a.c.mesaj.mesajGonder(bId, 'yazılamadan');
    await b.olay('mesaj', (o) => o.kayit.metin === 'yazılamadan');
    const zarf = gelenZarf(gelenler, await mesajKimligi(a, bId, 'yazılamadan'))!;
    // Kuyruğun sonuna eklenen iş, mesajın partisi bitince çalışır.
    await ic(b).sirala('test: sıra sonu', async () => {});
    expect(onaylar.flat()).not.toContain(zarf);
    expect(await zarfBekliyor(zarf)).toBe(true);
    // Program kapanır; diskteki durum mesaj çözülmeden öncekidir. Açılınca sunucu zarfı yeniden gönderir.
    b.durdur();
    const b7 = await istemci(b.dizin);
    await b7.c.pinGir(PIN);
    await hazir(b7);
    await bekle(async () => !(await zarfBekliyor(zarf)), 'yeniden gelen zarf onaylandı');
    expect((await b7.c.mesaj.gecmis(aId)).filter((m) => m.metin === 'yazılamadan')).toHaveLength(1);
    // Oturum bozulmadı: sonraki mesaj doğrudan çözülür.
    await a.c.mesaj.mesajGonder(bId, 'yazılabildikten sonra');
    await b7.olay('mesaj', (o) => o.kayit.metin === 'yazılabildikten sonra');
    b = b7;
  });

  it('geçmiş dosyası o an yazılamıyorsa çözülmüş mesaj kaybolmaz: "teslim" denmez; dosya açılınca ya da program yeniden başlayınca kaydedilir', async () => {
    const [aId, bId] = [a.c.ben!.id, b.c.ben!.id];
    const durum = async (id: string) => (await a.c.mesaj.gecmis(bId)).find((m) => m.mesaj_id === id)?.durum;
    /** Mesaj Burak'a ulaşır ama kaydedilemez: zarf sunucuda durur, gönderen "teslim edildi" görmez. */
    const kilitliykenGonder = async (metin: string) => {
      const gelenler = gelenleriIzle(b);
      const { ertelenen } = (b.c as unknown as { oturum: { mesaj: { ertelenen: Map<number, unknown> } } }).oturum.mesaj;
      const ac = await dosyayiKilitle(join(b.dizin, 'gecmis', `${aId}.log`));
      await a.c.mesaj.mesajGonder(bId, metin);
      const id = await mesajKimligi(a, bId, metin);
      const zarf = await bekle(() => gelenZarf(gelenler, id), 'zarf geldi');
      await bekle(() => ertelenen.has(zarf), 'zarf ertelendi');
      await new Promise((r) => setTimeout(r, 700)); // teslim bilgisi yarım saniye toplanır
      expect(await durum(id)).toBe('gonderildi');
      expect(await zarfBekliyor(zarf)).toBe(true);
      return { id, zarf, ac };
    };

    const gercek = globalThis.setTimeout;
    const zamanla = vi
      .spyOn(globalThis, 'setTimeout')
      .mockImplementation(((f: () => void, ms?: number) => gercek(f, ms === 20_000 ? 2000 : ms)) as typeof setTimeout);
    try {
      const ilk = await kilitliykenGonder('dosya kilitliyken');
      await ilk.ac();
      await b.olay('mesaj', (o) => o.kayit.mesaj_id === ilk.id);
      await bekle(async () => (await durum(ilk.id)) === 'teslim', 'yazılınca teslim');
      await bekle(async () => !(await zarfBekliyor(ilk.zarf)), 'zarf onaylandı');

      // Bekleyen mesajın arkasından gelen silme ve düzenleme onu bekler; hedefi bulamayıp boşa gitmez.
      const silinen = await kilitliykenGonder('silinecek');
      await a.c.mesaj.mesajGonder(bId, 'düzenlenecek');
      const duzenlenen = await mesajKimligi(a, bId, 'düzenlenecek');
      await bekle(async () => (await durum(duzenlenen)) === 'gonderildi', 'sunucu aldı');
      await a.c.mesaj.herkestenSil(bId, silinen.id);
      await a.c.mesaj.mesajDuzenle(bId, duzenlenen, 'düzenlendi');
      await silinen.ac();
      await bekle(async () => (await b.c.mesaj.gecmis(aId)).some((m) => m.metin === 'düzenlendi'), 'düzenleme uygulandı');
      const gelen = (await b.c.mesaj.gecmis(aId)).filter((m) => [silinen.id, duzenlenen].includes(m.mesaj_id));
      expect(gelen.map((m) => [m.metin, !!m.silindi])).toEqual([
        [undefined, true],
        ['düzenlendi', false],
      ]);
      await bekle(async () => !(await zarfBekliyor(silinen.zarf)), 'silinenin zarfı onaylandı');

      // Satır eklendi ama diske işlenemedi (elektrik kesilse kaybolurdu): onay da teslim bilgisi de gitmez.
      const { Gecmis } = await import('../src/main/gecmis');
      const gelenler = gelenleriIzle(b);
      const isle = vi.spyOn(Gecmis.prototype, 'diskeIsle').mockResolvedValue(new Set([aId]));
      const mesajlar: { id: string; zarf: number }[] = [];
      // Mesajlar yine hemen görünür; sonraki, öncekinin onayını beklemez.
      for (const metin of ['işlenemeyen', 'işlenmeden silinen']) {
        await a.c.mesaj.mesajGonder(bId, metin);
        const id = await mesajKimligi(a, bId, metin);
        await b.olay('mesaj', (o) => o.kayit.mesaj_id === id);
        mesajlar.push({ id, zarf: gelenZarf(gelenler, id)! });
      }
      await new Promise((r) => setTimeout(r, 700));
      for (const { id, zarf } of mesajlar) {
        expect(await durum(id)).toBe('gonderildi');
        expect(await zarfBekliyor(zarf)).toBe(true);
      }
      // Kullanıcının bu arada sildiği mesaj, zarfı yeniden denenince geri gelmez.
      await b.c.mesaj.mesajSil(aId, mesajlar[1]!.id);
      isle.mockRestore();
      for (const { id, zarf } of mesajlar) await bekle(async () => (await durum(id)) === 'teslim' && !(await zarfBekliyor(zarf)), 'işlenince onaylandı');
      const kalan = (await b.c.mesaj.gecmis(aId)).filter((m) => mesajlar.some(({ id }) => id === m.mesaj_id));
      expect(kalan.map((m) => m.metin)).toEqual(['işlenemeyen']);

      // Başka bir sohbetin dosyası işlenemiyorsa bu sohbet beklemez.
      const baskasi = vi.spyOn(Gecmis.prototype, 'diskeIsle').mockResolvedValue(new Set([999]));
      await a.c.mesaj.mesajGonder(bId, 'başka sohbet kilitliyken');
      const etkilenmeyen = await mesajKimligi(a, bId, 'başka sohbet kilitliyken');
      await bekle(async () => (await durum(etkilenmeyen)) === 'teslim', 'başka sohbet kilitliyken teslim');
      baskasi.mockRestore();
    } finally {
      zamanla.mockRestore();
    }

    // Dosya açılmadan program kapanır: Signal durumu ilerlemiştir, zarf yeniden çözülemez; içerik durumla birlikte saklıdır.
    const ikinci = await kilitliykenGonder('kapanmadan yazılamayan');
    b.durdur();
    await ikinci.ac();
    const b8 = await istemci(b.dizin);
    await b8.c.pinGir(PIN);
    await hazir(b8);
    await bekle(async () => !(await zarfBekliyor(ikinci.zarf)), 'yeniden gelen zarf onaylandı');
    expect((await b8.c.mesaj.gecmis(aId)).filter((m) => m.yon === 'gelen').slice(-2).map((m) => m.metin)).toEqual([
      'başka sohbet kilitliyken',
      'kapanmadan yazılamayan',
    ]);
    await a.c.mesaj.mesajGonder(bId, 'oturum sürüyor');
    await b8.olay('mesaj', (o) => o.kayit.metin === 'oturum sürüyor');
    b = b8;
  });

  it('program PIN beklerken de bağlanır: mesaj alınır ve teslim edilir, bildirimde gönderen görünür ama metin görünmez', async () => {
    const [aId, bId] = [a.c.ben!.id, b.c.ben!.id];
    b.durdur();
    const b8 = await istemci(b.dizin);
    await hazir(b8);
    expect(b8.c.asama).toBe('kilitli');
    await a.c.mesaj.mesajGonder(bId, 'kilitliyken gizli');
    const gelen = await b8.olay('mesaj', (o) => o.kayit.metin === 'kilitliyken gizli');
    await a.olay('mesaj_durum', (o) => o.kisi_id === bId && o.mesaj_id === gelen.kayit.mesaj_id && o.durum === 'teslim');
    // Sohbette önceki testlerden okunmamış mesaj kaldıysa (yeniden açılışta da sayılır) bildirim sayıyı yazar.
    await bekle(() => b8.bildirimMetinleri.some((m) => /^(Yeni mesaj|\d+ yeni mesaj)$/.test(m)), 'kilitliyken bildirim');
    expect(b8.bildirimler).toContain('Ayşe DENEME');
    expect(b8.bildirimMetinleri.join('|')).not.toContain('gizli');
    expect(b8.c.asama).toBe('kilitli');
    // PIN girilince mesaj geçmişte durur; okunmamıştır.
    expect(await b8.c.pinGir(PIN)).toEqual({ ok: true });
    expect(b8.c.asama).toBe('hazir');
    expect((await b8.c.mesaj.gecmis(aId)).at(-1)).toMatchObject({ metin: 'kilitliyken gizli', yon: 'gelen' });
    expect(b8.c.kisiListesi().okunmamis[aId]).toBeGreaterThanOrEqual(1);
    b = b8;
  });

  it('Köprü kilitlenince oturum açık kalır: mesajlar alınır, PIN yeniden bağlanmadan açar, sonra bildirim yine metniyle çıkar', async () => {
    const [aId, bId] = [a.c.ben!.id, b.c.ben!.id];
    const ag = ic(b).oturum.ag;
    const baglanti = () => b.olaylar.filter((o) => o.t === 'baglanti').length;
    const [oncekiBaglanti, oncekiBildirim] = [baglanti(), b.bildirimMetinleri.length];
    // Sohbet penceresi önde: o ana dek gelenler okunmuştur.
    b.c.ondekiSohbet = aId;
    await b.c.mesaj.okundu(aId);
    b.c.kilitle();
    expect(b.c.asama).toBe('kilitli');
    // Kilitlenince öndeki sohbet de bırakılır: gelen mesaj okunmuş sayılmaz, bildirim çıkar.
    expect(b.c.ondekiSohbet).toBeNull();
    await a.c.mesaj.mesajGonder(bId, 'kilitlendikten sonra');
    await b.olay('mesaj', (o) => o.kayit.metin === 'kilitlendikten sonra');
    await bekle(() => b.bildirimMetinleri.slice(oncekiBildirim).includes('Yeni mesaj'), 'kilitliyken bildirim');
    expect(b.bildirimMetinleri.slice(oncekiBildirim).join('|')).not.toContain('kilitlendikten');
    expect(await b.c.pinGir('7393')).toMatchObject({ ok: false, kaldirildi: false });
    expect(b.c.asama).toBe('kilitli');
    expect(await b.c.pinGir(PIN)).toEqual({ ok: true });
    expect(b.c.asama).toBe('hazir');
    expect(ic(b).oturum.ag).toBe(ag);
    expect(baglanti()).toBe(oncekiBaglanti);
    expect((await b.c.mesaj.gecmis(aId)).at(-1)?.metin).toBe('kilitlendikten sonra');
    await a.c.mesaj.mesajGonder(bId, 'kilit açıkken');
    // Bildirimdeki sayı sohbetin okunmamış toplamıdır (kilitliyken gelen mesaj da henüz okunmadı): bildirim, aynı
    // sohbetin önceki bildiriminin yerine geçer.
    await bekle(() => b.bildirimMetinleri.includes('2 yeni mesaj — kilit açıkken'), 'metinli bildirim');
  });

  it('hesap varken yeni giriş yapılamaz: kilitliyken gelen giriş isteği kimliği değiştirmez, kilidi açmaz, sunucuya gitmez', async () => {
    const aId = a.c.ben!.id;
    const kimlik = () => (b.c as unknown as { kimlik: { yerel_anahtar: string } }).kimlik;
    // Diskteki şifreleme kimliği. Dosyanın baytları karşılaştırılmaz: kilitliyken de gelen mesajlar ve teslim bilgileri
    // oturum durumunu yazmayı sürdürür, dosya iki okuma arasında haklı olarak değişebilir.
    const { SignalDepo } = await import('../src/main/signal');
    const signalKimligi = async () => {
      const depo = await SignalDepo.ac(join(b.dizin, 'signal.bin'), kimlik().yerel_anahtar);
      const { kimlik: anahtar, kayit_no } = (depo as unknown as { d: { kimlik: string; kayit_no: number } }).d;
      return { anahtar, kayit_no };
    };
    const [onceki, signal] = [kimlik(), await signalKimligi()];
    const yabanci = { tc: tc(77), ad: 'Yabancı', soyad: 'Deneme', unvan: 'Büro Görevlisi' as const, vakif_id: vakifId };
    const girisIstekleri = () => istekler.filter((i) => i.url.endsWith('/api/katil')).length;
    const istekSayisi = girisIstekleri();
    b.c.kilitle();
    await expect(b.c.katil(yabanci)).rejects.toThrow('zaten bir hesap var');
    expect(b.c.asama).toBe('kilitli');
    expect(kimlik()).toBe(onceki);
    // Şifreleme kimliği de yerinde: eski sürümde yeni giriş bu dosyanın üzerine yazıyordu (başka bir anahtarla
    // yazılmış dosya burada açılamaz, test düşer).
    expect(await signalKimligi()).toEqual(signal);
    expect(girisIstekleri()).toBe(istekSayisi);
    expect(await b.c.pinGir(PIN)).toEqual({ ok: true });
    // Kilit açıkken de olmaz: önce hesap bu bilgisayardan kaldırılır.
    await expect(b.c.katil(yabanci)).rejects.toThrow('zaten bir hesap var');
    expect((await b.c.mesaj.gecmis(aId)).at(-1)?.metin).toBe('kilit açıkken');
    // Giriş onayı beklenirken de: bekleyen kimlik yerinde kalır.
    const yeni = await istemci();
    await yeni.c.katil({ ...yabanci, tc: tc(78) });
    expect(yeni.c.asama).toBe('onay_bekliyor');
    await expect(yeni.c.katil({ ...yabanci, tc: tc(79) })).rejects.toThrow('zaten bir hesap var');
    await yeni.c.kaldir();
    expect(yeni.c.asama).toBe('giris');
  });

  it('kilit ekranı kimin Köprü’sü olduğunu, neden kilitlendiğini, bekleyenlerin yalnızca sayısını ve kalan PIN hakkını bilir', async () => {
    const aId = a.c.ben!.id;
    b.c.kilitle('bosta');
    expect(await b.c.kilitBilgisi(15)).toMatchObject({
      ben: { ad: 'Burak', soyad: 'DENEME', vakif: 'DENEME' },
      neden: 'bosta',
      bostaDk: 15,
      kalanHak: 5,
      baska: null,
      // Tek bilgisayarı var: "PIN'imi unuttum" bunun son bilgisayar olduğunu yazar.
      kaldirma: { bilinmiyor: false, onayci: null, son: true },
    });
    // Kilitliyken gelen mesaj sayıya eklenir; kimden geldiği ve metni kilit bilgisinde yoktur.
    const once = (await b.c.kilitBilgisi(15)).mesaj;
    await a.c.mesaj.mesajGonder(b.c.ben!.id, 'kilitliyken gelen');
    await b.olay('mesaj', (o) => o.kayit.metin === 'kilitliyken gelen');
    const k = await b.c.kilitBilgisi(15);
    expect(k.mesaj).toBe(once + 1);
    expect(JSON.stringify(k)).not.toContain('kilitliyken gelen');
    expect(JSON.stringify(k)).not.toContain('Ayşe');
    // Yanlış PIN hakkı kilit ekranı yeniden açılsa da bilinir; doğru PIN sıfırlar.
    expect(await b.c.pinGir('7393')).toEqual({ ok: false, kalan: 4, kaldirildi: false });
    expect((await b.c.kilitBilgisi(15)).kalanHak).toBe(4);
    expect(await b.c.pinGir(PIN)).toEqual({ ok: true });
    expect((await b.c.kilitBilgisi(15)).kalanHak).toBe(5);
    await b.c.mesaj.okundu(aId);
    // Kilit düğmesiyle kilitlenince neden o olur.
    b.c.kilitle();
    expect((await b.c.kilitBilgisi(15)).neden).toBe('elle');
    expect(await b.c.pinGir(PIN)).toEqual({ ok: true });
  });

  it('kilitliyken duyuru sayısı olaydan güncellenir; duyuru listesi her olayda sunucudan istenmez', async () => {
    // Herkese giden bir duyuruda kilitli bütün programlar listeyi aynı anda isterse sunucu yığılır (denetim, WS-02).
    // Kilit açıkken pencere listeyi ister; okunmamışlar ana süreçte de yenilenir.
    await b.c.duyurular();
    const once = b.c.okunmamisDuyuru;
    b.c.kilitle();
    const istekler = vi.spyOn(b.c.sunucu, 'duyurular');
    try {
      const yeniOlay = (kosul: (o: Extract<Olay, { t: 'duyuru' }>) => boolean) => {
        const bas = b.olaylar.length;
        return bekle(() => b.olaylar.slice(bas).find((o): o is Extract<Olay, { t: 'duyuru' }> => o.t === 'duyuru' && kosul(o)), 'yeni duyuru olayı');
      };
      let bekleyen = yeniOlay((o) => o.okunmamis !== undefined);
      await a.c.sunucu.duyuruYaz('vakif', 'Kilitliyken gelen duyuru');
      const { okunmamis: id } = await bekleyen;
      expect((await b.c.kilitBilgisi(15)).duyuru).toBe(once + 1);
      // Duyuru kaldırılınca olay okunmamışlardan düşer; sayı yine olaydan güncellenir.
      bekleyen = yeniOlay((o) => !!o.okunan?.includes(id!));
      await a.c.sunucu.duyuruSil(id!);
      await bekleyen;
      expect((await b.c.kilitBilgisi(15)).duyuru).toBe(once);
      expect(istekler).not.toHaveBeenCalled();
      // Bağlantı yeniden kurulunca (kopukken olay kaçmış olabilir) sayı bir kez, rastgele bir gecikmeyle tazelenir.
      const rastgele = vi.spyOn(Math, 'random').mockReturnValue(0);
      ic(b).oturum.ag.emit('bagli');
      rastgele.mockRestore();
      await vi.waitFor(() => expect(istekler).toHaveBeenCalledTimes(1));
    } finally {
      istekler.mockRestore();
      expect(await b.c.pinGir(PIN)).toEqual({ ok: true });
    }
  });

  it('hatırlatıcı kilit açıkken başlığıyla, kilitliyken içeriksiz uyarır; kilit açılınca bekleyenler durur', async () => {
    const uyarilar: { baslik: string; metin: string }[] = [];
    b.c.on('hatirlatma', (u) => uyarilar.push(u));
    const onceki = b.olaylar.filter((o) => o.t === 'hatirlaticilar').length;
    await b.c.hatirlatici.kaydet({ baslik: 'Açıkken gelen', onem: 'normal', baslangic: Date.now() - 1000 });
    expect(uyarilar).toEqual([{ baslik: 'Hatırlatıcı', metin: 'Açıkken gelen' }]);
    expect(b.c.bekleyenHatirlatici).toBe(1);
    expect(b.olaylar.filter((o) => o.t === 'hatirlaticilar').length).toBeGreaterThan(onceki);
    await b.c.hatirlatici.kaydet({ baslik: 'Gizli kalacak', onem: 'acil', baslangic: Date.now() + 300 });
    b.c.kilitle();
    await bekle(() => uyarilar.length > 1, 'kilitliyken uyarı');
    expect(uyarilar[1]).toEqual({ baslik: 'Hatırlatıcı', metin: 'Zamanı gelen hatırlatıcınız var' });
    expect(await b.c.pinGir(PIN)).toEqual({ ok: true });
    expect(b.c.bekleyenHatirlatici).toBe(2);
    expect((await b.c.hatirlatici.hepsi()).map((h) => h.baslik)).toEqual(['Açıkken gelen', 'Gizli kalacak']);
    // Dosya şifrelidir: başlık diskte açık durmaz.
    expect(await readFile(join(b.dizin, 'hatirlaticilar.bin'), 'utf8')).not.toContain('Gizli');
    const [ilk] = await b.c.hatirlatici.hepsi();
    await b.c.hatirlatici.tamamla(ilk!.id, ilk!.zaman);
    expect(b.c.bekleyenHatirlatici).toBe(1);
  });

  it('değiştirilmiş program: mesajın zamanı sunucununkidir; süresi geçmiş mesaj karşı taraftan düzenlenemez, silinemez', async () => {
    const [aId, bId] = [a.c.ben!.id, b.c.ben!.id];
    // Ayşe'nin programı değiştirilmiş: içeriği kendi kurar, süre denetimi yapmadan gönderir.
    const sahte = a.c.mesaj as unknown as {
      icerikOlustur(sohbetId: number, tur: object): { mesaj_id: string; zaman: string };
      hat: { gonder(sohbetId: number, icerik: object): Promise<void> };
    };
    const gonder = async (tur: object, zaman?: string) => {
      const i = { ...sahte.icerikOlustur(bId, tur), ...(zaman && { zaman }) };
      await sahte.hat.gonder(bId, i);
      return i.mesaj_id;
    };
    const kayit = async (id: string) => (await b.c.mesaj.gecmis(aId)).find((m) => m.mesaj_id === id)!;
    const sira = async () => (await b.c.mesaj.gecmis(aId)).map((m) => m.metin).filter((m) => m?.startsWith('zaman:'));

    // On yıl ileri ve on yıl geri tarihli mesajlar alıcıda geldikleri anla, geliş sırasıyla durur.
    const once = Date.now();
    const ileri = await gonder({ tur: 'metin', metin: 'zaman: ileri' }, new Date(once + 10 * 365 * 86_400_000).toISOString());
    const geri = await gonder({ tur: 'metin', metin: 'zaman: geri' }, new Date(once - 10 * 365 * 86_400_000).toISOString());
    await a.c.mesaj.mesajGonder(bId, 'zaman: gerçek');
    await b.olay('mesaj', (o) => o.kayit.metin === 'zaman: gerçek');
    expect(await sira()).toEqual(['zaman: ileri', 'zaman: geri', 'zaman: gerçek']);
    for (const id of [ileri, geri]) expect(Math.abs(Date.parse((await kayit(id)).zaman) - once)).toBeLessThan(60_000);

    // Yeni mesaj süresi içinde düzenlenir ve silinir (dürüst programın yaptığı).
    const yeni = await gonder({ tur: 'metin', metin: 'zaman: yeni' });
    await gonder({ tur: 'duzenle', hedef_mesaj_id: yeni, metin: 'zaman: düzeltildi' });
    await b.olay('mesaj_duzenle', (o) => o.mesaj_id === yeni && o.metin === 'zaman: düzeltildi');

    // Burak'taki iki mesaj eskimiş olsun: biri 16 dakikalık, öteki 25 saatlik.
    const depo = (b.c as unknown as { oturum: { gecmis: { bul(s: number, m: string): Promise<{ zaman: string } | undefined> } } }).oturum.gecmis;
    const eskit = async (id: string, ms: number) => void ((await depo.bul(aId, id))!.zaman = new Date(Date.now() - ms).toISOString());
    await eskit(ileri, 21 * 60_000);
    await eskit(geri, 25 * 3_600_000);
    // İçeriğe yazılan eski tarih de işe yaramaz: süre, isteğin sunucuya ulaştığı ana göre ölçülür.
    await gonder({ tur: 'duzenle', hedef_mesaj_id: ileri, metin: 'sonradan değişti' }, new Date(Date.now() - 20 * 60_000).toISOString());
    await gonder({ tur: 'sil', hedef_mesaj_id: geri }, new Date(Date.now() - 24 * 3_600_000).toISOString());
    // 16 dakikalık mesaj hâlâ silinebilir (24 saat dolmadı).
    const isaret = await gonder({ tur: 'metin', metin: 'zaman: işaret' });
    await b.olay('mesaj', (o) => o.kayit.mesaj_id === isaret);
    expect(await kayit(ileri)).toMatchObject({ metin: 'zaman: ileri' });
    expect(await kayit(ileri)).not.toHaveProperty('duzenlendi');
    expect(await kayit(geri)).toMatchObject({ metin: 'zaman: geri' });
    await gonder({ tur: 'sil', hedef_mesaj_id: ileri });
    await b.olay('mesaj_silindi', (o) => o.mesaj_id === ileri && o.herkesten);

    // Sahte alıntı: Burak'ın yazdığı mesaja yazmadığı bir söz yakıştırılır. Alıntı Burak'taki asıl mesajdan kurulur.
    await b.c.mesaj.mesajGonder(aId, 'toplantı saat kaçta?');
    const asil = await mesajKimligi(b, aId, 'toplantı saat kaçta?');
    await a.olay('mesaj', (o) => o.kayit.mesaj_id === asil);
    const sahteAlinti = await gonder({ tur: 'metin', metin: 'buna ne dersin', yanit: { mesaj_id: asil, ozet: 'İstifa ediyorum', gonderen_kullanici_id: aId } });
    // Burak'ta hiç olmayan bir mesajın alıntısı saklanır ama doğrulanamadığı işaretlenir.
    const olmayan = await gonder({ tur: 'metin', metin: 'bunu sen yazdın', yanit: { mesaj_id: randomUUID(), ozet: 'Hiç yazılmadı', gonderen_kullanici_id: bId } });
    await b.olay('mesaj', (o) => o.kayit.mesaj_id === olmayan);
    expect((await kayit(sahteAlinti)).yanit).toEqual({ mesaj_id: asil, ozet: 'toplantı saat kaçta?', kimden: 'ben' });
    expect((await kayit(olmayan)).yanit).toMatchObject({ ozet: 'Hiç yazılmadı', kimden: 'ben', yok: true });
  });

  it('sunucuya ulaşmış mesaj bağlantı yokken düzenlenmez; henüz gönderilmemiş mesaj düzenlenir ve son haliyle gider', async () => {
    const [aId, bId] = [a.c.ben!.id, b.c.ben!.id];
    await a.c.mesaj.mesajGonder(bId, 'ulaşmış mesaj');
    const ulasan = await b.olay('mesaj', (o) => o.kayit.metin === 'ulaşmış mesaj');
    a.durdur();
    await bekle(() => !a.c.bagli, 'bağlantı kesildi');
    await expect(a.c.mesaj.mesajDuzenle(bId, ulasan.kayit.mesaj_id, 'bağlantısız düzeltme')).rejects.toThrow('sunucuya bağlı');
    await a.c.mesaj.mesajGonder(bId, 'yolda bekleyen');
    await a.c.mesaj.mesajDuzenle(bId, await mesajKimligi(a, bId, 'yolda bekleyen'), 'yolda düzeltildi');
    // Program yeniden açılır: bekleyen mesaj son haliyle gider.
    const a9 = await istemci(a.dizin);
    await a9.c.pinGir(PIN);
    await hazir(a9);
    await bekle(async () => (await b.c.mesaj.gecmis(aId)).some((m) => m.metin === 'yolda düzeltildi'), 'düzeltilmiş mesaj');
    expect((await b.c.mesaj.gecmis(aId)).find((m) => m.mesaj_id === ulasan.kayit.mesaj_id)?.metin).toBe('ulaşmış mesaj');
    a = a9;
  });

  it('Çevrimdışı yalnızca görünmezliktir: program bağlı kalır, durumdan PIN sorulmadan çıkılır', async () => {
    const bId = b.c.ben!.id;
    const durum = () => a.c.kisiListesi().kisiler.find((k) => k.id === bId)?.durum;
    b.c.durumAyarla('cevrimdisi', '');
    await bekle(() => durum() === 'cevrimdisi', 'görünmez');
    await a.c.mesaj.mesajGonder(bId, 'görünmezken');
    await b.olay('mesaj', (o) => o.kayit.metin === 'görünmezken');
    b.c.durumAyarla('cevrimici', '');
    await bekle(() => durum() === 'cevrimici', 'yeniden çevrimiçi');
  });

  it('yanıtlar Chromium önbelleğine (diske, şifresiz) yazılmaz; yalnızca profil fotoğrafı önbelleklenir', async () => {
    expect(await a.c.foto(b.c.ben!.id, 1)).toBeNull();
    const yol = (i: { url: string }) => new URL(i.url).pathname;
    expect(istekler.filter((i) => yol(i).startsWith('/api/foto/')).map((i) => i.cache)).toEqual(['default']);
    const oteki = istekler.filter((i) => !yol(i).startsWith('/api/foto/'));
    expect(new Set(oteki.map(yol))).toContain('/api/kullanicilar');
    expect(oteki.filter((i) => i.cache !== 'no-store').map(yol)).toEqual([]);
  });

  it('hesabıma başka bilgisayarımdan eklenen cihazın uyarısı kalıcıdır: diske yazılır, oturumu kapatılınca kalkar', async () => {
    const aId = a.c.ben!.id;
    // Ayşe'nin yeni cihaz testinde açılan ikinci bilgisayarı; üçüncüsünü o onaylar.
    // (İlk bilgisayarın yeniden açılmadan önceki, durdurulmuş kopyaları da listededir: cihaz numarasıyla ayrılır.)
    const cihazNo = (i: Istemci) => (i.c as unknown as { kimlik: { cihaz_id: number } | null }).kimlik?.cihaz_id;
    const a2 = istemciler.find((i) => i.c.ben?.id === aId && cihazNo(i) !== cihazNo(a))!;
    const a3 = await istemci();
    await a3.c.katil({ tc: tc(1), ad: 'Ayşe', soyad: 'Deneme', unvan: 'Büro Görevlisi', vakif_id: vakifId });
    const istek = await bekle(async () => (await a2.c.sunucu.cihazIstekleri())[0], 'cihaz isteği');
    expect(await a2.c.cihazOnayla(istek.id, false, PIN)).toEqual({ ok: true });

    // Onayı vermeyen bilgisayar uyarılır; uyarı kimlik kaydına yazılır (program yeniden açılınca da durur).
    expect((await a.olay('yeni_cihazlar', (o) => o.liste.length > 0)).liste).toEqual([istek.id]);
    expect(a.bildirimler).toContain('Yeni bilgisayar');
    const diskteki = async () => (JSON.parse(await readFile(join(a.dizin, 'kimlik.bin'), 'utf8')) as { yeni_cihazlar?: number[] }).yeni_cihazlar;
    await bekle(async () => (await diskteki())?.[0] === istek.id, 'uyarı diske yazıldı');
    // Onaylayan bilgisayar uyarılmaz.
    await bekle(() => a2.c.mesaj.anahtarlar.cihazlar(aId)?.length === 3, 'onaylayan yeni cihazı öğrendi');
    expect(a2.c.mesaj.anahtarlar.yeniCihazlar()).toEqual([]);
    expect(a2.bildirimler).not.toContain('Yeni bilgisayar');

    // Tanımadığım bilgisayarın oturumunu kapatırım: uyarı kendiliğinden kalkar.
    expect(await a.c.cihazKapat(istek.id, PIN)).toEqual({ ok: true });
    await a.olay('yeni_cihazlar', (o) => o.liste.length === 0);
    await bekle(async () => (await diskteki())?.length === 0, 'uyarı diskten kalktı');
    // Kapatılan bilgisayar verisini silip girişe döner (olay, temizlik bitince gelir).
    await a3.olay('asama', (o) => o.asama === 'giris');
  });

  it(
    'uzun süre açılmayan bilgisayarın oturumu kapanınca geçmiş ve hatırlatıcılar silinmez: aynı kişi yeniden girince geri gelir, başkası girerse silinir',
    { timeout: 60_000 },
    async () => {
      // Denetim, T-WS-02: sunucu `CIHAZ_OMRU_GUN` gün bağlanmayan bilgisayarın oturumunu kapatır. Program bunu "hesabım kaldırıldı"
      // sayıp bütün geçmişi ve hatırlatıcıları habersizce siliyordu; sunucuda yedekleri yoktur.
      const [uzakta, yazan] = [await uye(19, 'Uzakta'), await uye(20, 'Yazan')];
      const [uId, yId] = [uzakta.c.ben!.id, yazan.c.ben!.id];
      const kisi = { tc: tc(19), ad: 'Uzakta', soyad: 'Deneme', unvan: 'Büro Görevlisi' as const };
      await yazan.c.mesaj.mesajGonder(uId, 'izinden önce');
      await uzakta.olay('mesaj', (o) => o.kayit.metin === 'izinden önce');
      await uzakta.c.hatirlatici.kaydet({ baslik: 'Dönünce bak', onem: 'normal', baslangic: Date.now() + 3_600_000 });
      // Son görülme bağlantı koparken de yazılır: kopuş sunucuda işlenene dek yinelenir.
      const sureyiDoldur = () =>
        bekle(async () => {
          await db.query(`UPDATE cihaz SET son_gorulme = now() - interval '${CIHAZ_OMRU_GUN + 1} days' WHERE kullanici_id = $1 AND iptal IS NULL`, [uId]);
          await temizle();
          return (await db.query('SELECT 1 FROM cihaz WHERE kullanici_id = $1 AND iptal IS NULL', [uId])).rows.length === 0;
        }, 'oturumun süresi doldu');
      uzakta.durdur();
      await sureyiDoldur();

      // Bilgisayar yeniden açılır: sunucu oturumun süresinin dolduğunu söyler. Program giriş ekranına döner, nedenini
      // bildirir ama geçmişi silmez; yeniden başlasa da saklananlar durur.
      const u2 = await istemci(uzakta.dizin);
      await bekle(() => u2.c.asama === 'giris', 'oturum kapandı');
      await bekle(() => u2.bildirimler.includes('Oturumunuz kapandı'), 'bildirim');
      expect(await u2.c.saklanan()).toBe(true);
      const u3 = await istemci(uzakta.dizin);
      expect(u3.c.asama).toBe('giris');
      expect(await u3.c.saklanan()).toBe(true);
      expect((await stat(join(u3.dizin, 'hatirlaticilar.bin'))).size).toBeGreaterThan(0);

      // Onay beklerken vazgeçilen giriş saklananlara dokunmaz.
      await u3.c.katil({ ...kisi, vakif_id: vakifId });
      expect(u3.c.asama).toBe('onay_bekliyor');
      await u3.c.kaldir();
      expect(u3.c.asama).toBe('giris');
      expect(await u3.c.saklanan()).toBe(true);

      // Aynı kişi yeniden giriş yapar (çalışan bilgisayarı kalmayan hesabın girişini müdür onaylar): geçmişi ve
      // hatırlatıcısı geri gelir, yeni mesajları da alır.
      await u3.c.katil({ ...kisi, vakif_id: vakifId });
      // Onaylanmamış giriş PIN belirleyip oturum açamaz: saklananlar ancak onaylanan girişe açılır.
      await expect(u3.c.pinOlustur(PIN)).rejects.toThrow('henüz onaylanmadı');
      const { rows } = await db.query<{ id: number }>('SELECT id FROM basvuru WHERE kullanici_id = $1', [uId]);
      expect(await basvuruOnayla(db, rows[0]!.id, null, SUNUCU_KARARI)).toMatchObject({ kullaniciId: uId });
      await bekle(() => u3.c.asama === 'pin_olustur', 'giriş onaylandı');
      // Onay beklenirken saklananlar durur; oturum ilk açıldığında sahibine geri verilir.
      expect(await u3.c.saklanan()).toBe(true);
      await u3.c.pinOlustur(PIN);
      await hazir(u3);
      expect(u3.c.asama).toBe('hazir');
      expect(u3.c.ben!.id).toBe(uId);
      expect(await u3.c.saklanan()).toBe(false);
      expect((await u3.c.mesaj.gecmis(yId)).map((m) => m.metin)).toEqual(['izinden önce']);
      expect((await u3.c.hatirlatici.hepsi()).map((h) => h.baslik)).toEqual(['Dönünce bak']);
      await yazan.c.mesaj.mesajGonder(uId, 'hoş geldin');
      await u3.olay('mesaj', (o) => o.kayit.metin === 'hoş geldin');

      // Oturum yeniden kapanır; bu kez bilgisayara başka biri giriş yapar: öncekinin verisi silinir.
      u3.durdur();
      await sureyiDoldur();
      const u4 = await istemci(uzakta.dizin);
      await bekle(() => u4.c.asama === 'giris', 'oturum yeniden kapandı');
      expect(await u4.c.saklanan()).toBe(true);
      await u4.c.katil({ tc: tc(21), ad: 'Başkası', soyad: 'Deneme', unvan: 'Büro Görevlisi', kod: await davet(false) });
      expect(u4.c.asama).toBe('pin_olustur');
      await u4.c.pinOlustur(PIN);
      await hazir(u4);
      expect(u4.c.asama).toBe('hazir');
      expect(u4.c.ben!.id).not.toBe(uId);
      expect(await u4.c.saklanan()).toBe(false);
      expect(u4.c.kisiListesi().sohbetler).toEqual([]);
      expect(await u4.c.mesaj.gecmis(yId)).toEqual([]);
      expect(await u4.c.hatirlatici.hepsi()).toEqual([]);
      u4.durdur();
      yazan.durdur();
    },
  );

  it('şifreleme dosyası (signal.bin) bozulursa geçmiş ve hatırlatıcılar silinmez: kişi yeniden girince geri gelir; dosyalar o an okunamıyorsa da silinmez', { timeout: 60_000 }, async () => {
    const u = await uye(22, 'Bozulan');
    const [uId, aId] = [u.c.ben!.id, a.c.ben!.id];
    await a.c.mesaj.mesajGonder(uId, 'bozulmadan önce');
    await u.olay('mesaj', (o) => o.kayit.metin === 'bozulmadan önce');
    // Teslim bilgisi, şifreleme dosyasının son yazmasından sonra gider: beklenmezse o yazma aşağıda bozulan dosyanın üstüne gelir.
    const mesajId = await mesajKimligi(a, uId, 'bozulmadan önce');
    await a.olay('mesaj_durum', (o) => o.mesaj_id === mesajId && o.durum === 'teslim');
    await u.c.hatirlatici.kaydet({ baslik: 'Durmalı', onem: 'normal', baslangic: Date.now() + 3_600_000 });
    u.durdur();
    await writeFile(join(u.dizin, 'signal.bin'), 'bozuk');

    // Sunucuya ulaşılamıyorken hiçbir şey değişmez: cihaz kaydı açık kalsaydı yeni giriş bu bilgisayarın onayını beklerdi.
    let u2: Istemci;
    agBozuk = (url) => url.endsWith('/api/cihaz');
    try {
      u2 = await istemci(u.dizin);
      expect(u2.c.asama).toBe('kilitli');
      await expect(u2.c.pinGir(PIN)).rejects.toThrow('sunucuya ulaşılamıyor');
      expect(u2.c.asama).toBe('kilitli');
    } finally {
      agBozuk = () => false;
    }
    // Geçmişin anahtarı saklanamazsa (disk dolu) hesap yerinde kalır: silinseydi geçmiş bir daha açılamazdı.
    const engel = join(u.dizin, 'emanet.bin.yeni');
    await mkdir(engel);
    await expect(u2.c.pinGir(PIN)).rejects.toThrow();
    expect(u2.c.asama).toBe('kilitli');
    await rm(engel, { recursive: true });
    // Cihaz kaydı önceki denemede kapandı; sunucu 401 verse de geçmiş korunur.
    expect(await u2.c.pinGir(PIN)).toEqual({ ok: true });
    expect(u2.c.asama).toBe('giris');
    expect(u2.bildirimler).toContain('Oturumunuz kapandı');
    expect(await u2.c.saklanan()).toBe(true);
    expect((await db.query('SELECT 1 FROM cihaz WHERE kullanici_id = $1 AND iptal IS NULL', [uId])).rows).toEqual([]);

    // Saklananların anahtarı girişte ya da oturum ilk açılırken okunamazsa sahibinin verisi başkasınınmış gibi silinmez.
    const kisi = { tc: tc(22), ad: 'Bozulan', soyad: 'Deneme', unvan: 'Büro Görevlisi' as const, kod: await davet(true) };
    const emanet = join(u.dizin, 'emanet.bin');
    let ac = await dosyayiKilitle(emanet);
    await expect(u2.c.katil(kisi)).rejects.toThrow('şu an okunamıyor');
    await ac();
    await u2.c.katil(kisi);
    ac = await dosyayiKilitle(emanet);
    await expect(u2.c.pinOlustur(PIN)).rejects.toThrow('şu an okunamıyor');
    await ac();
    // PIN belirlenmiştir: program kilit ekranına geçer, PIN girilince oturum açılır.
    expect(u2.olaylar.filter((o) => o.t === 'asama').at(-1)).toEqual({ t: 'asama', asama: 'kilitli' });
    expect(await u2.c.pinGir(PIN)).toEqual({ ok: true });
    await hazir(u2);
    expect(u2.c.ben!.id).toBe(uId);
    expect(await u2.c.saklanan()).toBe(false);
    expect((await u2.c.mesaj.gecmis(aId)).map((m) => m.metin)).toEqual(['bozulmadan önce']);
    expect((await u2.c.hatirlatici.hepsi()).map((h) => h.baslik)).toEqual(['Durmalı']);
    u2.durdur();
  });

  it('oturum açılırken hesap kaldırılırsa o oturum kurulmaz: aynı çalışmada yeniden giriş yapan bağlanır', async () => {
    const i = await uye(23, 'Çabuk');
    i.durdur();
    // Açılıştaki ilk deneme dosya okunamadığı için başarısız olur; ikincisi PIN girilince başlar.
    const ac = await dosyayiKilitle(join(i.dizin, 'signal.bin'));
    const i2 = await istemci(i.dizin);
    await ac();
    expect(i2.c.asama).toBe('kilitli');
    const { Gecmis } = await import('../src/main/gecmis');
    let birak!: () => void;
    const okuma = vi.spyOn(Gecmis.prototype, 'gonderilmeyenler').mockImplementationOnce(() => new Promise((coz) => (birak = () => coz([]))));
    const giris = i2.c.pinGir(PIN);
    await bekle(() => okuma.mock.calls.length > 0, 'dosyalar okunuyor');
    await i2.c.kaldir();
    birak();
    await giris;
    expect(i2.c.asama).toBe('giris');
    expect(ic(i2).oturum).toBeNull();
    await i2.c.katil({ tc: tc(23), ad: 'Çabuk', soyad: 'Deneme', unvan: 'Büro Görevlisi', kod: await davet(true) });
    await i2.c.pinOlustur(PIN);
    await hazir(i2);
    expect(i2.c.bagli).toBe(true);
    i2.durdur();
  });

  it('kullanıcı kaldırılınca yerel kimlik ve önbellek silinir, giriş ekranına dönülür', async () => {
    const onceki = onbellekSilme;
    const ag = ic(b).oturum.ag;
    const hatirlaticiDosyasi = join(b.dizin, 'hatirlaticilar.bin');
    expect((await stat(hatirlaticiDosyasi)).size).toBeGreaterThan(0);
    // Kaldırma sürerken gelen hatırlatıcı isteği, dosya silindikten sonra onu yeniden oluşturmaz.
    const gecKalan = b.c.hatirlatici.kaydet({ baslik: 'Geç kalan', onem: 'normal', baslangic: Date.now() + 60_000 }).catch(() => {});
    const kaldirma = b.c.kaldir();
    // Sunucu cihazı iptal edince soketi de kapatır; bu haber kaldırma isteğinin yanıtından önce gelebilir. Temizlik yine bir kez yapılır.
    ag.emit('oturum_gecersiz');
    await kaldirma;
    expect(onbellekSilme).toBe(onceki + 1);
    expect(b.olaylar.filter((o) => o.t === 'asama' && o.asama === 'giris')).toHaveLength(1);
    expect(b.c.asama).toBe('giris');
    expect(b.c.ben).toBeNull();
    expect(() => b.c.mesaj).toThrow('Oturum açık değil');
    await gecKalan;
    await expect(stat(hatirlaticiDosyasi)).rejects.toThrow();
    expect(() => b.c.hatirlatici).toThrow('Oturum açık değil');
    expect(b.c.bekleyenHatirlatici).toBe(0);
    const b3 = await istemci(b.dizin);
    expect(b3.c.asama).toBe('giris');
  });

  it(
    'bilgisayarı kalmayan kişiye yazılan mesaj gönderende bekler; kişi yeniden girince kendiliğinden, düzenlenmiş haliyle gider',
    { timeout: 60_000 },
    async () => {
      const g = await uye(11, 'Gül');
      const [aId, gId] = [a.c.ben!.id, g.c.ben!.id];
      const durum = async (i: Istemci, id: string) => (await i.c.mesaj.gecmis(gId)).find((m) => m.mesaj_id === id)?.durum;
      /** Gül yeni bir kurulumla, aynı T.C. ve yeni bir davetle girer (çalışan bilgisayarı kalmadığı için onay beklemez). */
      const yenidenGir = async () => {
        const i = await istemci();
        await i.c.katil({ tc: tc(11), ad: 'Gül', soyad: 'Deneme', unvan: 'Büro Görevlisi', kod: await davet(true) });
        await i.c.pinOlustur(PIN);
        await hazir(i);
        expect(i.c.ben!.id).toBe(gId);
        return i;
      };
      await a.c.mesaj.mesajGonder(gId, 'giderken');
      await g.olay('mesaj', (o) => o.kayit.metin === 'giderken');
      expect(await a.c.mesaj.bilgisayariVar(gId)).toBe(true);

      // Gül hesabını tek bilgisayarından kaldırır: mesajı şifreleyecek cihaz kalmaz. Ayşe'nin açık sohbeti bunu yazmadan
      // önce de bilir (sohbet açılınca sorar; açıkken olay gelir).
      await g.c.kaldir();
      expect(await a.c.mesaj.bilgisayariVar(gId)).toBe(false);
      await a.olay('bilgisayar', (o) => o.kisi_id === gId && !o.var);
      await a.c.mesaj.mesajGonder(gId, 'yokken yazdm');
      const ilk = await mesajKimligi(a, gId, 'yokken yazdm');
      await a.olay('mesaj_durum', (o) => o.mesaj_id === ilk && o.durum === 'bekliyor');
      expect((await db.query('SELECT 1 FROM zarf WHERE mesaj_id = $1', [ilk])).rows).toEqual([]);
      await a.c.mesaj.mesajDuzenle(gId, ilk, 'yokken yazdım');

      // Gül yeniden girer: Ayşe hiçbir şey yapmadan mesaj, ardından düzenlemesi gider.
      const g2 = await yenidenGir();
      await bekle(async () => (await g2.c.mesaj.gecmis(aId)).some((m) => m.mesaj_id === ilk && m.metin === 'yokken yazdım'), 'bekleyen mesaj düzenlenmiş haliyle ulaştı');
      await bekle(async () => (await durum(a, ilk)) === 'teslim', 'bekleyen mesaj teslim edildi');
      // Yeni bilgisayar eski yazışmayı bilmez: yalnızca bekleyen mesaj gelir.
      expect((await g2.c.mesaj.gecmis(aId)).filter((m) => m.yon === 'gelen').map((m) => m.metin)).toEqual(['yokken yazdım']);
      expect(await a.c.mesaj.bilgisayariVar(gId)).toBe(true);
      // Grup sohbetinde sorulmaz.
      expect(await a.c.mesaj.bilgisayariVar(grupSohbeti(1))).toBeNull();

      // Bekleyen mesaj program kapanıp açılınca da bekler ve alıcı girince gider.
      await g2.c.kaldir();
      await a.c.mesaj.mesajGonder(gId, 'kapanmadan önce');
      const ikinci = await mesajKimligi(a, gId, 'kapanmadan önce');
      await a.olay('mesaj_durum', (o) => o.mesaj_id === ikinci && o.durum === 'bekliyor');
      a.durdur();
      const a10 = await istemci(a.dizin);
      await a10.c.pinGir(PIN);
      await hazir(a10);
      a = a10;
      expect(await durum(a, ikinci)).toBe('bekliyor');
      // Gül, Ayşe'nin programı açılırken (sunucu ona cihaz değişikliklerini haber vermeye başlamadan) da girebilir:
      // haber kaçsa bile mesaj gider.
      const g3 = await yenidenGir();
      await g3.olay('mesaj', (o) => o.kayit.mesaj_id === ikinci && o.kayit.metin === 'kapanmadan önce');
      await bekle(async () => (await durum(a, ikinci)) === 'teslim', 'yeniden açılıştan sonra bekleyen mesaj teslim edildi');
    },
  );

  it(
    'bilgisayarı kalmayan kişiyle sohbette silme, ifade ve okundu öteki bilgisayarıma ulaşır; bekleyen mesaj iki bilgisayarımda aynı saatle durur',
    { timeout: 60_000 },
    async () => {
      const g = await uye(81, 'Oya');
      const h = await uye(82, 'Sedat', true);
      const [gId, hId] = [g.c.ben!.id, h.c.ben!.id];
      const g2 = await istemci();
      await g2.c.katil({ tc: tc(81), ad: 'Oya', soyad: 'Deneme', unvan: 'Büro Görevlisi', vakif_id: vakifId });
      const istek = await bekle(async () => (await g.c.sunucu.cihazIstekleri())[0], 'cihaz isteği');
      expect(await g.c.cihazOnayla(istek.id, false, PIN)).toEqual({ ok: true });
      await bekle(() => g2.c.asama === 'pin_olustur', 'onay');
      await g2.c.pinOlustur(PIN);
      await hazir(g2);
      await bekle(() => g.c.mesaj.anahtarlar.cihazlar(gId)?.length === 2, 'ikinci bilgisayar bilindi');

      const kaynak = join(g.dizin, 'ekran.txt');
      await writeFile(kaynak, 'ekran görüntüsü');
      await g.c.mesaj.dosyaGonder(hId, kaynak);
      const dosya = await g2.olay('mesaj', (o) => o.kayit.dosya?.ad === 'ekran.txt');
      await h.olay('mesaj', (o) => o.kayit.mesaj_id === dosya.kayit.mesaj_id);
      await h.c.mesaj.mesajGonder(gId, 'tamamdır');
      const gelen = await g.olay('mesaj', (o) => o.kayit.metin === 'tamamdır');
      await g2.olay('mesaj', (o) => o.kayit.metin === 'tamamdır');
      const okunmamis = (i: Istemci) => i.c.kisiListesi().okunmamis[hId] ?? 0;
      expect(okunmamis(g2)).toBe(1);

      // Sedat hesabını tek bilgisayarından kaldırır; Oya dosyayı ondan sonra herkesten siler.
      await h.c.kaldir();
      await g.olay('bilgisayar', (o) => o.kisi_id === hId && !o.var);
      await g.c.mesaj.okundu(hId);
      await g.c.mesaj.ifadeBirak(hId, gelen.kayit.mesaj_id, '👍');
      await g.c.mesaj.herkestenSil(hId, dosya.kayit.mesaj_id);
      await g2.olay('mesaj_silindi', (o) => o.mesaj_id === dosya.kayit.mesaj_id && o.herkesten);
      await g2.olay('mesaj_ifade', (o) => o.mesaj_id === gelen.kayit.mesaj_id && o.ifadeler.ben === '👍');
      await bekle(() => okunmamis(g2) === 0, 'okundu öteki bilgisayarda da işlendi');
      expect((await g2.c.mesaj.gecmis(hId)).find((m) => m.mesaj_id === dosya.kayit.mesaj_id)).toMatchObject({ yon: 'giden', silindi: true });

      // Yazılan mesaj yazıldığı bilgisayarda bekler; Sedat girince gider ve öteki bilgisayarda da yazıldığı saatle durur.
      await g.c.mesaj.mesajGonder(hId, 'sizi bekledi');
      const bekleyen = (await g.c.mesaj.gecmis(hId)).find((m) => m.metin === 'sizi bekledi')!;
      expect(bekleyen.durum).toBe('bekliyor');
      const h2 = await istemci();
      await h2.c.katil({ tc: tc(82), ad: 'Sedat', soyad: 'Deneme', unvan: 'Büro Görevlisi', kod: await davet(true) });
      await h2.c.pinOlustur(PIN);
      await hazir(h2);
      const ulasan = await h2.olay('mesaj', (o) => o.kayit.mesaj_id === bekleyen.mesaj_id);
      const oteki = await g2.olay('mesaj', (o) => o.kayit.mesaj_id === bekleyen.mesaj_id);
      expect(oteki.kayit.zaman).toBe(bekleyen.zaman);
      // Alıcıda zaman sunucununkidir: gönderenin bildirdiğine güvenilmez.
      expect(ulasan.kayit.zaman > bekleyen.zaman).toBe(true);
    },
  );

  it(
    'yeni bilgisayara taşınma: yalnızca T.C. ile eklenir; geçmişi, gönderilememiş mesajı ve hatırlatıcıları devralır, sonra eski bilgisayardaki oturumu kapatır',
    { timeout: 60_000 },
    async () => {
      const h = await uye(12, 'Hale');
      const aId = a.c.ben!.id;
      const bId = (await db.query<{ id: number }>(`SELECT id FROM kullanici WHERE ad = 'Burak'`)).rows[0]!.id;
      await h.c.mesaj.mesajGonder(aId, 'taşınmadan önce');
      await a.olay('mesaj', (o) => o.kayit.metin === 'taşınmadan önce');
      // Burak'ın bilgisayarı yok (hesabını kaldırdı): mesaj Hale'nin bilgisayarında bekliyor.
      await h.c.mesaj.mesajGonder(bId, 'taşınırken bekleyen');
      const bekleyen = await mesajKimligi(h, bId, 'taşınırken bekleyen');
      await h.olay('mesaj_durum', (o) => o.mesaj_id === bekleyen && o.durum === 'bekliyor');
      // Hatırlatıcılar: biri tekrarlı ve bekliyor, biri tamamlanmış; ikisi de taşınır.
      await h.c.hatirlatici.kaydet({ baslik: 'Taşınacak iş', onem: 'onemli', baslangic: Date.now() + 3_600_000, tekrar: { t: 'gun', her: 1 } });
      const biten = Date.now() + 3_600_000;
      await h.c.hatirlatici.tamamla(await h.c.hatirlatici.kaydet({ baslik: 'Bitmiş iş', onem: 'normal', baslangic: biten }), biten);
      const hatirlaticilar = structuredClone(await h.c.hatirlatici.hepsi());
      expect(hatirlaticilar).toHaveLength(2);

      // Yeni bilgisayar: form yok, yalnızca T.C. Açık oturumu olmayan T.C. geri çevrilir, giriş ekranında kalınır.
      const h2 = await istemci();
      await expect(h2.c.bilgisayarEkle(tc(987))).rejects.toThrow('bulunamadı');
      expect(h2.c.asama).toBe('giris');
      await h2.c.bilgisayarEkle(tc(12));
      expect(h2.c.asama).toBe('onay_bekliyor');
      const istek = await bekle(async () => (await h.c.sunucu.cihazIstekleri())[0], 'cihaz isteği');
      expect(istek.kod).toBe(h2.c.bekleme()?.kod);
      expect(await h.c.cihazOnayla(istek.id, true, PIN)).toEqual({ ok: true });
      // Eski bilgisayar kendini kapatmaz: yeni bilgisayar hazır olana kadar çalışır.
      expect(h.c.asama).toBe('hazir');
      await bekle(() => h2.c.asama === 'pin_olustur', 'giriş onaylandı');
      await h2.c.pinOlustur(PIN);
      await hazir(h2);

      // Yeni bilgisayar geçmişi içe alır, sonra eski oturumu kapatır; eski bilgisayar nedenini söyleyip girişe döner.
      await h.olay('asama', (o) => o.asama === 'giris');
      expect(h.bildirimler).toContain('Hesabınız taşındı');
      await bekle(() => h2.bildirimler.includes('Hesabınız bu bilgisayara taşındı'), 'taşınma bildirimi');
      expect((await h2.c.mesaj.gecmis(aId)).map((m) => m.metin)).toEqual(['taşınmadan önce']);
      expect((await h2.c.mesaj.gecmis(bId)).find((m) => m.mesaj_id === bekleyen)).toMatchObject({ yon: 'giden', durum: 'bekliyor' });
      expect((await h2.c.sunucu.cihazlarim()).map((c) => c.bu)).toEqual([true]);
      expect(await h2.c.hatirlatici.hepsi()).toEqual(hatirlaticilar);

      // Gönderilememiş mesajı yeni bilgisayar devraldı: Burak yeniden girince ondan gider.
      const b4 = await istemci();
      await b4.c.katil({ tc: tc(2), ad: 'Burak', soyad: 'Deneme', unvan: 'Büro Görevlisi', kod: await davet(true) });
      await b4.c.pinOlustur(PIN);
      await hazir(b4);
      await b4.olay('mesaj', (o) => o.kayit.mesaj_id === bekleyen && o.kayit.metin === 'taşınırken bekleyen');
      await bekle(async () => (await h2.c.mesaj.gecmis(bId)).find((m) => m.mesaj_id === bekleyen)?.durum === 'teslim', 'devralınan mesaj teslim edildi');
      b = b4;
    },
  );

  it(
    'geçmiş her zaman aktarılır: onayda sormadan, başka yerden eklenen bilgisayara "Tanıyorum" denince; uzun süre kapalı kalan bilgisayar eksiğini öteki bilgisayarımdan alır',
    { timeout: 60_000 },
    async () => {
      const aId = a.c.ben!.id;
      const kimlik = (i: Istemci) => (i.c as unknown as { kimlik: { cihaz_id: number; son_baglanti?: string } | null }).kimlik;
      // Ayşe'nin ikinci bilgisayarı (yeni cihaz testinde açıldı); ilk bilgisayarın durdurulmuş eski kopyaları aynı cihazdır.
      const a2 = istemciler.find((i) => i.c.ben?.id === aId && kimlik(i)?.cihaz_id !== kimlik(a)?.cihaz_id && i.c.bagli)!;

      // Üçüncü bilgisayarı ikincisi onaylar: geçmiş sorulmadan gider. İlk bilgisayar onu tanımaz, ona geçmiş göndermez.
      const a4 = await istemci();
      await a4.c.bilgisayarEkle(tc(1));
      const istek = await bekle(async () => (await a2.c.sunucu.cihazIstekleri())[0], 'cihaz isteği');
      const ag = ic(a).oturum.ag;
      const gidenler: number[][] = [];
      const asil = ag.gonder.bind(ag);
      ag.gonder = (m) => {
        if (m.t === 'zarf_gonder') gidenler.push(m.kopyalar!.map((k) => k.cihaz_id));
        return asil(m);
      };
      // Hatırlatıcılar bilgisayarlar arasında eşitlenir: hesabın öteki bilgisayarına hemen, yeni bilgisayara geçmişle gider.
      await a2.c.hatirlatici.kaydet({ baslik: 'İkinci bilgisayarda yazıldı', onem: 'normal', baslangic: Date.now() + 3_600_000 });
      await bekle(async () => (await a.c.hatirlatici.hepsi()).some((h) => h.baslik === 'İkinci bilgisayarda yazıldı'), 'öteki bilgisayara eşitlendi');
      expect(await a2.c.cihazOnayla(istek.id, false, PIN)).toEqual({ ok: true });
      await bekle(() => a4.c.asama === 'pin_olustur', 'giriş onaylandı');
      await a4.c.pinOlustur(PIN);
      await hazir(a4);
      await bekle(() => a4.bildirimler.includes('Mesaj geçmişiniz aktarıldı'), 'onaylayan bilgisayardan geçmiş');
      expect(await a4.c.hatirlatici.hepsi()).toEqual(await a2.c.hatirlatici.hepsi());
      expect((await a4.c.hatirlatici.hepsi()).map((h) => h.baslik)).toContain('İkinci bilgisayarda yazıldı');
      // Onaylayan bilgisayarın oturumu açık kalır; Köprü artık yeni bilgisayarda kullanıldığı için kilitlenir.
      await bekle(() => a2.c.asama === 'kilitli', 'onaylayan bilgisayar kilitlendi');
      expect(a2.c.ben).not.toBeNull();
      await a.olay('yeni_cihazlar', (o) => o.liste.includes(istek.id));
      expect(gidenler.filter((k) => k.length === 1 && k[0] === istek.id)).toEqual([]);
      // "Tanıyorum": uyarı kalkar, ilk bilgisayardaki geçmiş de yalnızca o bilgisayara gider.
      await a.c.cihazlariTanidim();
      expect(a.c.mesaj.anahtarlar.yeniCihazlar()).toEqual([]);
      await bekle(() => gidenler.some((k) => k.length === 1 && k[0] === istek.id), 'tanınan bilgisayara geçmiş');

      // İkinci bilgisayar bir mesajı kaçırmış olsun ve 40 gündür bağlanmamış görünsün: bağlanınca eksiğini ister, alır.
      const gId = (await db.query<{ id: number }>(`SELECT id FROM kullanici WHERE ad = 'Gül'`)).rows[0]!.id;
      const eksik = (await a.c.mesaj.gecmis(gId)).find((m) => m.metin === 'giderken')!;
      await bekle(async () => (await a2.c.mesaj.gecmis(gId)).some((m) => m.mesaj_id === eksik.mesaj_id), 'ikinci bilgisayarda mesajın kopyası');
      await a2.c.mesaj.mesajSil(gId, eksik.mesaj_id);
      expect((await a2.c.mesaj.gecmis(gId)).some((m) => m.mesaj_id === eksik.mesaj_id)).toBe(false);
      // Yakında bağlanmış bilgisayar bir şey istemez.
      ic(a2).oturum.ag.emit('bagli');
      await new Promise((r) => setTimeout(r, 500));
      expect((await a2.c.mesaj.gecmis(gId)).some((m) => m.mesaj_id === eksik.mesaj_id)).toBe(false);
      kimlik(a2)!.son_baglanti = new Date(Date.now() - 40 * 24 * 3600 * 1000).toISOString();
      ic(a2).oturum.ag.emit('bagli');
      await bekle(async () => (await a2.c.mesaj.gecmis(gId)).some((m) => m.mesaj_id === eksik.mesaj_id), 'eksik mesaj öteki bilgisayardan geldi');
    },
  );
  it(
    'Köprü tek bilgisayarda kullanılır: PIN girilen etkin olur, öteki kilitlenir ve bildirim göstermez; okunan mesaj ötekinde de okunur; hatırlatıcılar eşitlenir, yalnızca kullanılan bilgisayar uyarır',
    { timeout: 60_000 },
    async () => {
      const e = await uye(13, 'Emel');
      const [eId, bId] = [e.c.ben!.id, b.c.ben!.id];
      const e2 = await istemci();
      await e2.c.bilgisayarEkle(tc(13));
      const istek = await bekle(async () => (await e.c.sunucu.cihazIstekleri())[0], 'cihaz isteği');
      expect(await e.c.cihazOnayla(istek.id, false, PIN)).toEqual({ ok: true });
      await bekle(() => e2.c.asama === 'pin_olustur', 'giriş onaylandı');
      await e2.c.pinOlustur(PIN);
      await hazir(e2);

      // İkinci bilgisayarda PIN girildi: ilki kilitlenir; kilit ekranı Köprü'nün nerede kullanıldığını söyler.
      const ikinciAd = (await e2.c.sunucu.cihazlarim()).find((c) => c.bu)!.ad;
      await e.olay('etkin', (o) => o.baska === ikinciAd);
      expect(e.c.asama).toBe('kilitli');
      expect(e.c.etkinBaska).toBe(ikinciAd);
      expect(e2.c.etkinBaska).toBeNull();
      expect((await e2.c.sunucu.cihazlarim()).map((c) => [c.bu, c.etkin])).toEqual([
        [false, false],
        [true, true],
      ]);

      // İkisi de mesajı alır, öteki bilgisayarda okunmamış sayısı artar; bildirim yalnızca kullanılan bilgisayarda çıkar.
      const ilkBildirimler = e.bildirimler.length;
      await b.c.mesaj.mesajGonder(eId, 'iki bilgisayara');
      await e2.olay('mesaj', (o) => o.kayit.metin === 'iki bilgisayara');
      await e.olay('mesaj', (o) => o.kayit.metin === 'iki bilgisayara');
      expect(e2.bildirimler).toContain('Burak DENEME');
      expect(e.bildirimler).toHaveLength(ilkBildirimler);
      expect(e.c.kisiListesi().okunmamis).toEqual({ [bId]: 1 });
      // Kullanılan bilgisayarda okununca ötekinde de okunmamıştan düşer.
      await e2.c.mesaj.okundu(bId);
      await bekle(() => e.c.kisiListesi().okunmamis[bId] === undefined, 'öteki bilgisayarda da okundu');

      // Hatırlatıcılar eşitlenir: eklenen, değişen, silinen öteki bilgisayara geçer.
      const ilkUyarilar: string[] = [];
      const ikinciUyarilar: string[] = [];
      e.c.on('hatirlatma', (u) => ilkUyarilar.push(u.metin));
      e2.c.on('hatirlatma', (u) => ikinciUyarilar.push(u.metin));
      const ilktekiler = async () => (await e.c.hatirlatici.hepsi()).map((h) => h.baslik);
      const id = await e2.c.hatirlatici.kaydet({ baslik: 'Rapor', onem: 'normal', baslangic: Date.now() + 3_600_000 });
      await bekle(async () => (await ilktekiler()).includes('Rapor'), 'eklenen hatırlatıcı');
      await e2.c.hatirlatici.kaydet({ baslik: 'Rapor (düzeltildi)', onem: 'onemli', baslangic: Date.now() + 3_600_000 }, id);
      await bekle(async () => (await ilktekiler()).includes('Rapor (düzeltildi)'), 'değişen hatırlatıcı');
      await e2.c.hatirlatici.sil([id]);
      await bekle(async () => (await ilktekiler()).length === 0, 'silinen hatırlatıcı');

      // Zamanı gelen hatırlatıcı yalnızca kullanılan bilgisayarda uyarır.
      await e2.c.hatirlatici.kaydet({ baslik: 'Şimdi', onem: 'normal', baslangic: Date.now() - 1000 });
      expect(ikinciUyarilar).toEqual(['Şimdi']);
      await bekle(async () => (await ilktekiler()).includes('Şimdi'), 'zamanı gelmiş hatırlatıcı eşitlendi');
      expect(ilkUyarilar).toEqual([]);

      // İlk bilgisayarda PIN girilince Köprü orada kullanılır: zamanı gelmiş hatırlatıcı orada bir kez uyarır, ikincisi kilitlenir.
      expect(await e.c.pinGir(PIN)).toEqual({ ok: true });
      expect(e.c.etkinBaska).toBeNull();
      expect(ilkUyarilar).toEqual(['Şimdi']);
      await e2.olay('etkin', (o) => o.baska !== null);
      expect(e2.c.asama).toBe('kilitli');
      const ikinciBildirimler = e2.bildirimler.length;
      await b.c.mesaj.mesajGonder(eId, 'şimdi ilkinde');
      await e2.olay('mesaj', (o) => o.kayit.metin === 'şimdi ilkinde');
      await e.olay('mesaj', (o) => o.kayit.metin === 'şimdi ilkinde');
      expect(e.bildirimler.at(-1)).toBe('Burak DENEME');
      expect(e2.bildirimler).toHaveLength(ikinciBildirimler);
    },
  );
});
