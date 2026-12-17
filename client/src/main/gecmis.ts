import { appendFile, mkdir, readdir, readFile, rm, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { z } from 'zod';
import { ulasmadi, type GecmisKayit, type Ifadeler, type MesajDurumu, type UyeDurumlari } from '../ortak';
import { atomikYaz } from './atomik';
import { yutVeKaydet } from './gunluk';
import { yerelCoz, yerelSifrele } from './kripto';

/** `duzenleme`: mesajın kaç kez düzenlendiği (bkz. DUZENLEME_UST). */
export type DepoKayit = GecmisKayit & { dosya_gizli?: { anahtar: string; sha256: string }; duzenleme?: number };

const disari = ({ dosya_gizli: _, duzenleme: __, ...m }: DepoKayit): GecmisKayit => m;

/**
 * Bir mesaj en çok bu kadar kez düzenlenir. Her düzenleme kayıt dosyasına bir satır ekler ve bildirim çıkarmaz:
 * sınır olmasa değiştirilmiş bir program, tek mesajı durmadan düzenleyerek karşı bilgisayarın diskini sessizce doldururdu.
 */
export const DUZENLEME_UST = 50;

type Satir =
  | { k: 'm'; m: DepoKayit }
  | { k: 'd'; mesaj_id: string; durum: MesajDurumu }
  | { k: 'i'; mesaj_id: string; kim: string; ifade: string }
  | { k: 'e'; mesaj_id: string; metin: string; zaman: string }
  | { k: 'u'; mesaj_id: string; kim: string; durum: 'teslim' | 'okundu' };

/** Yalnızca metin mesajı ve yalnızca daha yeni düzenleme uygulanır (iki cihazdan gelen düzenlemeler sırasız gelebilir). */
function duzenlemeUygula(m: DepoKayit, metin: string, zaman: string): boolean {
  if (m.metin === undefined || (m.duzenlendi && zaman <= m.duzenlendi) || (m.duzenleme ?? 0) >= DUZENLEME_UST) return false;
  m.metin = metin;
  m.duzenlendi = zaman;
  m.duzenleme = (m.duzenleme ?? 0) + 1;
  return true;
}

/** Boş ifade kaldırmadır; hiç ifade kalmazsa alan silinir. */
function ifadeUygula(m: DepoKayit, kim: string, ifade: string) {
  const yeni: Ifadeler = { ...m.ifadeler };
  if (ifade) yeni[kim] = ifade;
  else delete yeni[kim];
  if (Object.keys(yeni).length) m.ifadeler = yeni;
  else delete m.ifadeler;
}

const SON = 500;

/**
 * Eskiden yeniye sıra. Zamanlar aynı biçimdedir (`toISOString`), harf harf karşılaştırma takvim sırasını verir;
 * `localeCompare` aynı sonucu onlarca kat yavaş bulur (100 bin kayıtta yarım saniyeden uzun).
 */
const zamanSirasi = (a: { zaman: string }, b: { zaman: string }) => (a.zaman < b.zaman ? -1 : a.zaman > b.zaman ? 1 : 0);

/**
 * Başka cihazıma aktarılan geçmiş paketi. Kendi cihazımdan gelir (Signal göndereni doğrular); yine de biçimi denetlenir.
 * Kayıtların bilinmeyen alanları korunur: daha yeni sürümün eklediği alan kaybolmasın. `hatirlaticilar` ve
 * `hatirlatici_silinenler` (0.1.88'den beri her pakette; 0.1.87 yalnızca taşınmada kayıtları gönderir) alanın
 * hatırlatıcılarıyla birleştirilir, her kaydı hatırlatıcı servisi denetler. Alanlar sürümü değiştirmeden eklendi: eski
 * sürüm onları yok sayar, paketin geri kalanını yine içe alır.
 */
export const GecmisPaketSema = z.object({
  surum: z.literal(1),
  sohbetler: z.array(
    z.object({
      id: z.number().int().refine((x) => x !== 0),
      kayitlar: z.array(
        z.looseObject({
          mesaj_id: z.string().min(1).max(100),
          yon: z.enum(['gelen', 'giden', 'bilgi']),
          zaman: z.string().min(1).max(40),
          durum: z.enum(['gonderiliyor', 'bekliyor', 'hata', 'gonderildi', 'teslim', 'okundu']),
        }),
      ),
    }),
  ),
  hatirlaticilar: z.array(z.unknown()).optional(),
  hatirlatici_silinenler: z.array(z.unknown()).optional(),
});
export type GecmisPaketi = {
  surum: 1;
  sohbetler: { id: number; kayitlar: DepoKayit[] }[];
  hatirlaticilar?: unknown[];
  hatirlatici_silinenler?: unknown[];
};

const SIRA: Record<MesajDurumu, number> = { gonderiliyor: 0, bekliyor: 0, hata: 0, gonderildi: 1, teslim: 2, okundu: 3 };

/** Durum yalnızca ileri gider (ör. okundu → teslim olmaz); sunucuya ulaşmamış durumlar (gönderiliyor, bekliyor, hata) birbirine geçer. */
export const ilerlerMi = (eski: MesajDurumu, yeni: MesajDurumu) =>
  SIRA[yeni] > SIRA[eski] || (SIRA[eski] === 0 && SIRA[yeni] === 0 && eski !== yeni);

/**
 * Sohbet başına şifreli, yalnızca eklenen kayıt dosyası. Durum değişiklikleri ayrı satır olarak eklenir,
 * okurken birleştirilir. Mesaj silinince dosya bellekteki son haliyle baştan yazılır: silinen içerik diskte kalmaz.
 * Geçmiş yalnızca bu cihazdadır.
 */
export class Gecmis {
  /**
   * Sohbet başına yükleme işi (sonucu değil, işin kendisi): aynı sohbet aynı anda iki yerden ilk kez
   * istenirse ikisi de aynı haritayı alır. Sonuç saklansaydı iki ayrı kopya oluşur, biri diğerini ezerdi.
   */
  private onbellek = new Map<number, Promise<Map<string, DepoKayit>>>();
  /** Sohbet dosyasına yazmalar sırayla yürür: dosya baştan yazılırken araya eklenen satır kaybolmasın. */
  private yazmaSirasi = new Map<number, Promise<unknown>>();

  constructor(
    private readonly dizin: string,
    private readonly anahtar: string,
  ) {}

  private yol(sohbetId: number) {
    return join(this.dizin, `${sohbetId}.log`);
  }

  private yukle(sohbetId: number): Promise<Map<string, DepoKayit>> {
    let is = this.onbellek.get(sohbetId);
    if (!is) {
      const yeni = (is = this.dosyadanOku(sohbetId));
      this.onbellek.set(sohbetId, yeni);
      // Okunamayan dosyanın yüklemesi saklanmaz: sonraki istek yeniden dener.
      yeni.catch(() => {
        if (this.onbellek.get(sohbetId) === yeni) this.onbellek.delete(sohbetId);
      });
    }
    return is;
  }

  private async dosyadanOku(sohbetId: number): Promise<Map<string, DepoKayit>> {
    const harita = new Map<string, DepoKayit>();
    let metin = '';
    try {
      metin = await readFile(this.yol(sohbetId), 'utf8');
    } catch (e) {
      // Yalnızca "dosya yok" boş geçmiştir. Şu an okunamayan dosya (kilitli, erişim yok) boş sayılsaydı sohbet boş
      // görünür, sonraki silme ya da baştan yazma da duran yazışmanın üzerine bu boş hali yazardı.
      if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e;
    }
    for (const s of metin.split('\n')) {
      if (!s) continue;
      try {
        const x = JSON.parse(yerelCoz(s, this.anahtar)) as Satir;
        if (x.k === 'm') harita.set(x.m.mesaj_id, x.m);
        else {
          const m = harita.get(x.mesaj_id);
          if (m && x.k === 'd') m.durum = x.durum;
          else if (m && x.k === 'i') ifadeUygula(m, x.kim, x.ifade);
          else if (m && x.k === 'e') duzenlemeUygula(m, x.metin, x.zaman);
          else if (m && x.k === 'u') m.uyeler = { ...m.uyeler, [x.kim]: x.durum };
        }
      } catch {
        /* yarım yazılmış satır */
      }
    }
    return harita;
  }

  private sirayla(sohbetId: number, f: () => Promise<void>): Promise<void> {
    const p = (this.yazmaSirasi.get(sohbetId) ?? Promise.resolve()).then(f);
    this.yazmaSirasi.set(sohbetId, p.catch(() => {}));
    return p;
  }

  private satir(s: Satir) {
    return yerelSifrele(JSON.stringify(s), this.anahtar) + '\n';
  }

  private ekle(sohbetId: number, s: Satir) {
    return this.sirayla(sohbetId, async () => {
      await mkdir(this.dizin, { recursive: true });
      await appendFile(this.yol(sohbetId), this.satir(s));
    });
  }

  /** Dosyayı bellekteki son haliyle baştan yazar; yazma yarıda kalırsa eski dosya yerinde kalır. */
  private yenidenYaz(sohbetId: number, h: Map<string, DepoKayit>) {
    return this.sirayla(sohbetId, () => atomikYaz(this.yol(sohbetId), [...h.values()].map((m) => this.satir({ k: 'm', m })).join('')));
  }

  async liste(sohbetId: number): Promise<GecmisKayit[]> {
    const t = [...(await this.yukle(sohbetId)).values()].sort(zamanSirasi);
    return t.slice(-SON).map(disari);
  }

  /**
   * Başka cihazıma aktarılacak kayıtlar: sohbetin tamamı (ya da `sonra` anından sonrası), dosya anahtarlarıyla. Sunucuya
   * ulaşmamış giden mesajlar alınmaz: bu cihaz onları gönderince öbür cihaza zaten gider (yoksa orada da kuyruğa girip
   * iki kez giderdi). `ulasmayanlar`: bu cihaz artık kullanılmayacak (taşınma); onlar da gider, göndermeyi öbür cihaz üstlenir.
   */
  async aktarilacak(sohbetId: number, s: { ulasmayanlar?: boolean | undefined; sonra?: string | undefined } = {}): Promise<DepoKayit[]> {
    return [...(await this.yukle(sohbetId)).values()]
      .filter((m) => (s.ulasmayanlar || !(m.yon === 'giden' && ulasmadi(m.durum))) && (s.sonra === undefined || m.zaman > s.sonra))
      .sort(zamanSirasi);
  }

  async kaydet(sohbetId: number, m: DepoKayit): Promise<boolean> {
    const h = await this.yukle(sohbetId);
    if (h.has(m.mesaj_id)) return false;
    h.set(m.mesaj_id, m);
    await this.ekle(sohbetId, { k: 'm', m });
    return true;
  }

  async durum(sohbetId: number, mesajId: string, durum: MesajDurumu): Promise<boolean> {
    const m = (await this.yukle(sohbetId)).get(mesajId);
    if (!m || !ilerlerMi(m.durum, durum)) return false;
    m.durum = durum;
    await this.ekle(sohbetId, { k: 'd', mesaj_id: mesajId, durum });
    return true;
  }

  /**
   * Gruba gönderdiğim mesajın bir üyedeki durumu (ulaştı / okudu); yalnızca ileri gider.
   * Mesaj benim değilse ya da değişiklik yoksa undefined, varsa bütün üyelerin durumu.
   */
  async uyeDurum(sohbetId: number, mesajId: string, uyeId: number, durum: 'teslim' | 'okundu'): Promise<UyeDurumlari | undefined> {
    const m = (await this.yukle(sohbetId)).get(mesajId);
    const eski = m?.uyeler?.[uyeId];
    if (!m || m.yon !== 'giden' || eski === durum || eski === 'okundu') return undefined;
    m.uyeler = { ...m.uyeler, [uyeId]: durum };
    await this.ekle(sohbetId, { k: 'u', mesaj_id: mesajId, kim: String(uyeId), durum });
    return m.uyeler;
  }

  /** Mesaja ifade bırakır/kaldırır; mesaj yoksa ya da değişiklik yoksa undefined, varsa yeni ifadeler. */
  async ifade(sohbetId: number, mesajId: string, kim: string, ifade: string): Promise<Ifadeler | undefined> {
    const m = (await this.yukle(sohbetId)).get(mesajId);
    if (!m || m.yon === 'bilgi' || m.silindi || (m.ifadeler?.[kim] ?? '') === ifade) return undefined;
    ifadeUygula(m, kim, ifade);
    await this.ekle(sohbetId, { k: 'i', mesaj_id: mesajId, kim, ifade });
    return m.ifadeler ?? {};
  }

  /**
   * Metin mesajını düzenler. yon: düzenleyenin yazdığı mesajın bu cihazdaki yönü (kendi mesajım 'giden',
   * karşı tarafın mesajı 'gelen'); kimse başkasının mesajını değiştiremez. Değişiklik yoksa undefined.
   */
  async duzenle(sohbetId: number, mesajId: string, yon: 'giden' | 'gelen', metin: string, zaman: string): Promise<DepoKayit | undefined> {
    const m = (await this.yukle(sohbetId)).get(mesajId);
    if (!m || m.yon !== yon || m.metin === metin || !duzenlemeUygula(m, metin, zaman)) return undefined;
    await this.ekle(sohbetId, { k: 'e', mesaj_id: mesajId, metin, zaman });
    return m;
  }

  /** Mesajı yalnızca bu cihazdan siler (her mesaj, her zaman). Mesaj yoksa false. */
  async mesajSil(sohbetId: number, mesajId: string): Promise<boolean> {
    const h = await this.yukle(sohbetId);
    if (!h.delete(mesajId)) return false;
    await this.yenidenYaz(sohbetId, h);
    return true;
  }

  /**
   * Mesajı yazan herkesten sildi: metin, dosya, alıntı ve ifadeler atılır, yerinde "silindi" kaydı kalır (aynı mesaj
   * yeniden gelirse kaydedilmez). Bu mesajı alıntılayan yanıtlardaki özet de silinir. yon: silen kişinin yazdığı mesajın
   * bu cihazdaki yönü; kimse başkasının mesajını silemez. Değişiklik yoksa false.
   */
  async herkestenSil(sohbetId: number, mesajId: string, yon: 'giden' | 'gelen'): Promise<boolean> {
    const h = await this.yukle(sohbetId);
    const m = h.get(mesajId);
    if (!m || m.yon !== yon || m.silindi) return false;
    h.set(mesajId, { mesaj_id: m.mesaj_id, yon: m.yon, zaman: m.zaman, durum: m.durum, ...(m.gonderen !== undefined && { gonderen: m.gonderen }), silindi: true });
    for (const [id, k] of h) if (k.yanit?.mesaj_id === mesajId && k.yanit.ozet) h.set(id, { ...k, yanit: { ...k.yanit, ozet: '' } });
    await this.yenidenYaz(sohbetId, h);
    return true;
  }

  /** Sohbetteki en son mesaj mı (liste önizlemesi güncellensin mi). */
  async sonMu(sohbetId: number, mesajId: string): Promise<boolean> {
    let son: DepoKayit | undefined;
    for (const m of (await this.yukle(sohbetId)).values()) if (m.yon !== 'bilgi' && (!son || m.zaman >= son.zaman)) son = m;
    return son?.mesaj_id === mesajId;
  }

  async bul(sohbetId: number, mesajId: string): Promise<DepoKayit | undefined> {
    return (await this.yukle(sohbetId)).get(mesajId);
  }

  /** Bu kişiyle tüm yazışmayı bu cihazdan siler (karşı tarafın kopyası etkilenmez). */
  async sil(sohbetId: number): Promise<void> {
    this.onbellek.delete(sohbetId);
    await this.sirayla(sohbetId, () => rm(this.yol(sohbetId), { force: true }));
  }

  /** Geçmişi olan sohbetlerin kişi kimlikleri, en son yazışılan önce. */
  async sohbetIdleri(): Promise<number[]> {
    let dosyalar: string[] = [];
    try {
      dosyalar = await readdir(this.dizin);
    } catch {
      return [];
    }
    const t: { id: number; zaman: number }[] = [];
    for (const d of dosyalar) {
      const m = /^(-?\d+)\.log$/.exec(d);
      if (m) t.push({ id: Number(m[1]), zaman: (await stat(join(this.dizin, d))).mtimeMs });
    }
    return t.sort((a, b) => b.zaman - a.zaman).map((x) => x.id);
  }

  /** Program kapanmadan önce sunucuya ulaşmamış, gönderilmeyi ya da alıcısını bekleyen giden mesajlar, tüm sohbetlerde. */
  async gonderilmeyenler(): Promise<{ sohbetId: number; kayit: DepoKayit }[]> {
    let dosyalar: string[] = [];
    try {
      dosyalar = await readdir(this.dizin);
    } catch {
      return [];
    }
    const sonuc: { sohbetId: number; kayit: DepoKayit }[] = [];
    for (const d of dosyalar) {
      const m = /^(-?\d+)\.log$/.exec(d);
      if (!m) continue;
      const sohbetId = Number(m[1]);
      // Şu an okunamayan sohbet oturumun açılmasını engellemez: bekleyen mesajı sonraki açılışta gönderilir.
      const kayitlar = await this.yukle(sohbetId).catch(yutVeKaydet(`geçmiş okunamadı (${sohbetId})`));
      for (const kayit of kayitlar?.values() ?? [])
        if (kayit.yon === 'giden' && (kayit.durum === 'gonderiliyor' || kayit.durum === 'bekliyor')) sonuc.push({ sohbetId, kayit });
    }
    return sonuc.sort((a, b) => zamanSirasi(a.kayit, b.kayit));
  }

  /** Okundu bildirimi gönderilmemiş gelen mesajlar. */
  async okunmamislar(sohbetId: number): Promise<string[]> {
    return [...(await this.yukle(sohbetId)).values()]
      .filter((m) => m.yon === 'gelen' && m.durum !== 'okundu')
      .map((m) => m.mesaj_id);
  }
}
