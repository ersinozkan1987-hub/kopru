import { existsSync } from 'node:fs';
import { appendFile, mkdir, open, readdir, readFile, rm, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { z } from 'zod';
import { ulasmadi, type GecmisKayit, type Ifadeler, type MesajDurumu, type UyeDurumlari } from '../ortak';
import { atomikYaz, kilitliyseYineDene } from './atomik';
import { gunluk, yutVeKaydet } from './gunluk';
import { yerelCoz, yerelSifrele } from './kripto';

/**
 * `duzenleme`: mesajın kaç kez düzenlendiği (bkz. DUZENLEME_UST). `ifade_zaman`: duran ifadelerin bırakıldığı an (kim →
 * zaman); 0.1.99'a kadar bırakılanlarda yoktur.
 */
export type DepoKayit = GecmisKayit & {
  dosya_gizli?: { anahtar: string; sha256: string };
  duzenleme?: number;
  ifade_zaman?: Record<string, string>;
};

const disari = ({ dosya_gizli: _, duzenleme: __, ifade_zaman: ___, ...m }: DepoKayit): GecmisKayit => m;

/** Sohbetin son hareketi: son mesaj ve ondan sonra bırakılmış bir ifade varsa o (kim: Ifadeler'deki anahtar). */
export interface SohbetSonu {
  mesaj: DepoKayit;
  ifade?: { mesaj: DepoKayit; kim: string; ifade: string };
}

/**
 * Bir mesaj en çok bu kadar kez düzenlenir. Her düzenleme kayıt dosyasına bir satır ekler ve bildirim çıkarmaz:
 * sınır olmasa değiştirilmiş bir program, tek mesajı durmadan düzenleyerek karşı bilgisayarın diskini sessizce doldururdu.
 */
export const DUZENLEME_UST = 50;

type Satir =
  | { k: 'm'; m: DepoKayit }
  | { k: 'd'; mesaj_id: string; durum: MesajDurumu }
  | { k: 'i'; mesaj_id: string; kim: string; ifade: string; zaman?: string }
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
function ifadeUygula(m: DepoKayit, kim: string, ifade: string, zaman?: string) {
  const yeni: Ifadeler = { ...m.ifadeler };
  const zamanlar = { ...m.ifade_zaman };
  if (ifade) yeni[kim] = ifade;
  else delete yeni[kim];
  if (ifade && zaman) zamanlar[kim] = zaman;
  else delete zamanlar[kim];
  if (Object.keys(yeni).length) m.ifadeler = yeni;
  else delete m.ifadeler;
  if (Object.keys(zamanlar).length) m.ifade_zaman = zamanlar;
  else delete m.ifade_zaman;
}

/** Bilgi satırları ("grubu kurdu" gibi) mesaj sayılmaz. */
function sonMesaj(h: Map<string, DepoKayit>): DepoKayit | undefined {
  let son: DepoKayit | undefined;
  for (const m of h.values()) if (m.yon !== 'bilgi' && (!son || m.zaman >= son.zaman)) son = m;
  return son;
}

const SON = 500;

/**
 * Eskiden yeniye sıra. Zamanlar aynı biçimdedir (`toISOString`), harf harf karşılaştırma takvim sırasını verir;
 * `localeCompare` aynı sonucu onlarca kat yavaş bulur (100 bin kayıtta yarım saniyeden uzun).
 */
export const zamanSirasi = (a: { zaman: string }, b: { zaman: string }) => (a.zaman < b.zaman ? -1 : a.zaman > b.zaman ? 1 : 0);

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
   * Okunmuş sohbetler. Değişiklik önce dosyaya yazılır, sonra buraya işlenir: yazılamayan mesaj kaydedilmiş görünmez.
   * Tersi olsaydı ikinci deneme "zaten var" sanılır, mesaj program kapanınca kaybolurdu.
   */
  private bellek = new Map<number, Map<string, DepoKayit>>();
  /** Sohbet başına iş sırası: okuma da yazma da sırayla yürür, her iş öncekinin bitmiş halini görür. */
  private sira = new Map<number, Promise<unknown>>();
  /** Satır eklenmiş ama henüz diske işlenmemiş (fsync) sohbet dosyaları; bkz. diskeIsle. */
  private islenmeyen = new Set<number>();
  private kapali = false;

  constructor(
    private readonly dizin: string,
    private readonly anahtar: string,
  ) {}

  private yol(sohbetId: number) {
    return join(this.dizin, `${sohbetId}.log`);
  }

  /** Hesap bu bilgisayardan kaldırılıyor: süren işler artık yazamaz, yoksa silinen dosyayı yeniden oluştururlardı. */
  kapat() {
    this.kapali = true;
  }

  /** İşi sohbetin sırasına koyar. İşin içinden aynı sohbet için yeniden çağrılmaz: kendini beklerdi. */
  private sirayla<T>(sohbetId: number, f: () => Promise<T>): Promise<T> {
    const p = (this.sira.get(sohbetId) ?? Promise.resolve()).then(f);
    this.sira.set(sohbetId, p.catch(() => {}));
    return p;
  }

  /** Sohbetin kayıtlarıyla çalışır; ilk kullanımda dosyadan okunur (okunamazsa hata verir, sonraki istek yeniden dener). */
  private kayitlarla<T>(sohbetId: number, f: (h: Map<string, DepoKayit>) => T | Promise<T>): Promise<T> {
    return this.sirayla(sohbetId, async () => {
      let h = this.bellek.get(sohbetId);
      if (!h) this.bellek.set(sohbetId, (h = await this.dosyadanOku(sohbetId)));
      return f(h);
    });
  }

  private async dosyadanOku(sohbetId: number): Promise<Map<string, DepoKayit>> {
    const harita = new Map<string, DepoKayit>();
    let metin = '';
    try {
      metin = await kilitliyseYineDene(() => readFile(this.yol(sohbetId), 'utf8'));
    } catch (e) {
      // Yalnızca "dosya yok" boş geçmiştir. Şu an okunamayan dosya (kilitli, erişim yok) boş sayılsaydı sohbet boş
      // görünür, sonraki silme ya da baştan yazma da duran yazışmanın üzerine bu boş hali yazardı.
      if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e;
    }
    let atlanan = 0;
    for (const s of metin.split('\n')) {
      if (!s) continue;
      try {
        const x = JSON.parse(yerelCoz(s, this.anahtar)) as Satir;
        if (x.k === 'm') harita.set(x.m.mesaj_id, x.m);
        else {
          const m = harita.get(x.mesaj_id);
          if (m && x.k === 'd') m.durum = x.durum;
          else if (m && x.k === 'i') ifadeUygula(m, x.kim, x.ifade, x.zaman);
          else if (m && x.k === 'e') duzenlemeUygula(m, x.metin, x.zaman);
          else if (m && x.k === 'u') m.uyeler = { ...m.uyeler, [x.kim]: x.durum };
        }
      } catch {
        atlanan++; // yarım yazılmış satır
      }
    }
    if (atlanan > 0) gunluk(`geçmişte okunamayan satır: ${atlanan} (sohbet ${sohbetId})`);
    return harita;
  }

  private satir(s: Satir) {
    return yerelSifrele(JSON.stringify(s), this.anahtar) + '\n';
  }

  /** Dosyaya satır ekler (sohbetin sırasındaki işin içinden). `h`: sohbetin satırdan önceki hali. */
  private async ekle(sohbetId: number, h: Map<string, DepoKayit>, s: Satir) {
    if (this.kapali) throw new Error('Oturum açık değil');
    await mkdir(this.dizin, { recursive: true });
    // Dosya dışarıdan kaldırılmış (ör. virüs programı karantinaya aldı): önce bellekteki haliyle yeniden yazılır, yoksa
    // yeni dosyada yalnızca bu satır olurdu.
    if (h.size > 0 && !existsSync(this.yol(sohbetId))) await this.yenidenYaz(sohbetId, h);
    // Başındaki satır sonu, elektrik kesintisinden ya da dolan diskten kalmış yarım satırı kapatır; yoksa yeni kayıt ona
    // yapışır, o da okunamazdı. Boş satır okurken atlanır.
    await kilitliyseYineDene(() => appendFile(this.yol(sohbetId), `\n${this.satir(s)}`));
    this.islenmeyen.add(sohbetId);
  }

  /**
   * Eklenen satırları diske işler (fsync): çağıran, sunucuya "aldım" demeden önce çağırır. İşlenmeden onaylanan mesaj
   * elektrik kesilince bu bilgisayardan da sunucudan da silinmiş olurdu. İşlenemeyen (kilitli dosya, dolu disk)
   * sohbetleri döner: yalnızca onların mesajları onaylanmaz, öteki sohbetler beklemez.
   */
  async diskeIsle(): Promise<Set<number>> {
    const islenemeyen = new Set<number>();
    await Promise.all(
      [...this.islenmeyen].map((id) =>
        this.sirayla(id, async () => {
          if (!this.islenmeyen.has(id)) return; // sırada beklerken işlendi ya da sohbet silindi
          await this.dosyayiIsle(id);
          this.islenmeyen.delete(id);
        }).catch((e: unknown) => {
          yutVeKaydet(`geçmiş diske işlenemedi (sohbet ${id})`)(e);
          islenemeyen.add(id);
        }),
      ),
    );
    return islenemeyen;
  }

  private async dosyayiIsle(sohbetId: number) {
    let d;
    try {
      d = await kilitliyseYineDene(() => open(this.yol(sohbetId), 'r+'));
    } catch (e) {
      const h = this.bellek.get(sohbetId);
      if ((e as NodeJS.ErrnoException).code !== 'ENOENT' || !h) throw e;
      // Dosya dışarıdan kaldırılmış (bkz. ekle).
      return this.yenidenYaz(sohbetId, h);
    }
    await d.sync().finally(() => d.close());
  }

  /** Dosyayı `h` ile baştan yazar, sonra belleği ona çevirir; yazma yarıda kalırsa eski dosya yerinde kalır. */
  private async yenidenYaz(sohbetId: number, h: Map<string, DepoKayit>) {
    if (this.kapali) throw new Error('Oturum açık değil');
    await atomikYaz(this.yol(sohbetId), [...h.values()].map((m) => this.satir({ k: 'm', m })).join(''));
    this.bellek.set(sohbetId, h);
  }

  liste(sohbetId: number): Promise<GecmisKayit[]> {
    return this.kayitlarla(sohbetId, (h) => [...h.values()].sort(zamanSirasi).slice(-SON).map(disari));
  }

  /**
   * Başka cihazıma aktarılacak kayıtlar: sohbetin tamamı (ya da `sonra` anından sonrası), dosya anahtarlarıyla. Sunucuya
   * ulaşmamış giden mesajlar alınmaz: bu cihaz onları gönderince öbür cihaza zaten gider (yoksa orada da kuyruğa girip
   * iki kez giderdi). `ulasmayanlar`: bu cihaz artık kullanılmayacak (taşınma); onlar da gider, göndermeyi öbür cihaz üstlenir.
   */
  aktarilacak(sohbetId: number, s: { ulasmayanlar?: boolean | undefined; sonra?: string | undefined } = {}): Promise<DepoKayit[]> {
    return this.kayitlarla(sohbetId, (h) =>
      [...h.values()]
        .filter((m) => (s.ulasmayanlar || !(m.yon === 'giden' && ulasmadi(m.durum))) && (s.sonra === undefined || m.zaman > s.sonra))
        .sort(zamanSirasi),
    );
  }

  kaydet(sohbetId: number, m: DepoKayit): Promise<boolean> {
    return this.kayitlarla(sohbetId, async (h) => {
      if (h.has(m.mesaj_id)) {
        // Yeniden gelen mesaj onaylanmamıştı: program, satır diske işlenmeden kapanmış olabilir.
        this.islenmeyen.add(sohbetId);
        return false;
      }
      await this.ekle(sohbetId, h, { k: 'm', m });
      h.set(m.mesaj_id, m);
      return true;
    });
  }

  durum(sohbetId: number, mesajId: string, durum: MesajDurumu): Promise<boolean> {
    return this.kayitlarla(sohbetId, async (h) => {
      const m = h.get(mesajId);
      if (!m || !ilerlerMi(m.durum, durum)) return false;
      await this.ekle(sohbetId, h, { k: 'd', mesaj_id: mesajId, durum });
      m.durum = durum;
      return true;
    });
  }

  /**
   * Gruba gönderdiğim mesajın bir üyedeki durumu (ulaştı / okudu); yalnızca ileri gider.
   * Mesaj benim değilse ya da değişiklik yoksa undefined, varsa bütün üyelerin durumu.
   */
  uyeDurum(sohbetId: number, mesajId: string, uyeId: number, durum: 'teslim' | 'okundu'): Promise<UyeDurumlari | undefined> {
    return this.kayitlarla(sohbetId, async (h) => {
      const m = h.get(mesajId);
      const eski = m?.uyeler?.[uyeId];
      if (!m || m.yon !== 'giden' || eski === durum || eski === 'okundu') return undefined;
      await this.ekle(sohbetId, h, { k: 'u', mesaj_id: mesajId, kim: String(uyeId), durum });
      return (m.uyeler = { ...m.uyeler, [uyeId]: durum });
    });
  }

  /**
   * Mesaja ifade bırakır/kaldırır; mesaj yoksa ya da değişiklik yoksa undefined, varsa yeni ifadeler. Gelen mesajın zamanı
   * sunucunun, benim ifademinki bu bilgisayarın saatidir: saat geriyse ifade, görülen son mesajdan önce bırakılmış sayılmaz.
   */
  ifade(sohbetId: number, mesajId: string, kim: string, ifade: string, zaman: string): Promise<Ifadeler | undefined> {
    return this.kayitlarla(sohbetId, async (h) => {
      const m = h.get(mesajId);
      if (!m || m.yon === 'bilgi' || m.silindi || (m.ifadeler?.[kim] ?? '') === ifade) return undefined;
      const son = sonMesaj(h)?.zaman ?? zaman;
      const an = son > zaman ? son : zaman;
      await this.ekle(sohbetId, h, { k: 'i', mesaj_id: mesajId, kim, ifade, zaman: an });
      ifadeUygula(m, kim, ifade, an);
      return m.ifadeler ?? {};
    });
  }

  /**
   * Metin mesajını düzenler. yon: düzenleyenin yazdığı mesajın bu cihazdaki yönü (kendi mesajım 'giden',
   * karşı tarafın mesajı 'gelen'); kimse başkasının mesajını değiştiremez. Değişiklik yoksa undefined.
   */
  duzenle(sohbetId: number, mesajId: string, yon: 'giden' | 'gelen', metin: string, zaman: string): Promise<DepoKayit | undefined> {
    return this.kayitlarla(sohbetId, async (h) => {
      const m = h.get(mesajId);
      const yeni = m && { ...m };
      if (!yeni || yeni.yon !== yon || yeni.metin === metin || !duzenlemeUygula(yeni, metin, zaman)) return undefined;
      await this.ekle(sohbetId, h, { k: 'e', mesaj_id: mesajId, metin, zaman });
      h.set(mesajId, yeni);
      return yeni;
    });
  }

  /** Mesajı yalnızca bu cihazdan siler (her mesaj, her zaman). Mesaj yoksa false. */
  mesajSil(sohbetId: number, mesajId: string): Promise<boolean> {
    return this.kayitlarla(sohbetId, async (h) => {
      const yeni = new Map(h);
      if (!yeni.delete(mesajId)) return false;
      await this.yenidenYaz(sohbetId, yeni);
      return true;
    });
  }

  /**
   * Mesajı yazan herkesten sildi: metin, dosya, alıntı ve ifadeler atılır, yerinde "silindi" kaydı kalır (aynı mesaj
   * yeniden gelirse kaydedilmez). Bu mesajı alıntılayan yanıtlardaki özet de silinir. yon: silen kişinin yazdığı mesajın
   * bu cihazdaki yönü; kimse başkasının mesajını silemez. Değişiklik yoksa false.
   */
  herkestenSil(sohbetId: number, mesajId: string, yon: 'giden' | 'gelen'): Promise<boolean> {
    return this.kayitlarla(sohbetId, async (h) => {
      const m = h.get(mesajId);
      if (!m || m.yon !== yon || m.silindi) return false;
      const yeni = new Map(h);
      yeni.set(mesajId, { mesaj_id: m.mesaj_id, yon: m.yon, zaman: m.zaman, durum: m.durum, ...(m.gonderen !== undefined && { gonderen: m.gonderen }), silindi: true });
      for (const [id, k] of h) if (k.yanit?.mesaj_id === mesajId && k.yanit.ozet) yeni.set(id, { ...k, yanit: { ...k.yanit, ozet: '' } });
      await this.yenidenYaz(sohbetId, yeni);
      return true;
    });
  }

  /** Sohbetin son hareketi (listedeki satır bundan kurulur); sohbette mesaj yoksa undefined. */
  sonu(sohbetId: number): Promise<SohbetSonu | undefined> {
    return this.kayitlarla(sohbetId, (h) => {
      const mesaj = sonMesaj(h);
      if (!mesaj) return undefined;
      let an = mesaj.zaman;
      let ifade: SohbetSonu['ifade'];
      for (const m of h.values())
        for (const [kim, zaman] of Object.entries(m.ifade_zaman ?? {}))
          if (zaman >= an && m.ifadeler?.[kim]) {
            an = zaman;
            ifade = { mesaj: m, kim, ifade: m.ifadeler[kim] };
          }
      return { mesaj, ...(ifade && { ifade }) };
    });
  }

  bul(sohbetId: number, mesajId: string): Promise<DepoKayit | undefined> {
    return this.kayitlarla(sohbetId, (h) => h.get(mesajId));
  }

  /** Bu kişiyle tüm yazışmayı bu cihazdan siler (karşı tarafın kopyası etkilenmez). */
  sil(sohbetId: number): Promise<void> {
    return this.sirayla(sohbetId, async () => {
      await rm(this.yol(sohbetId), { force: true });
      this.bellek.delete(sohbetId);
      this.islenmeyen.delete(sohbetId);
    });
  }

  /** Geçmişi olan sohbetlerin kişi kimlikleri, en son yazışılan önce. */
  async sohbetIdleri(): Promise<number[]> {
    let dosyalar: string[];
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
    let dosyalar: string[];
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
      await this.kayitlarla(sohbetId, (h) => {
        for (const kayit of h.values())
          if (kayit.yon === 'giden' && (kayit.durum === 'gonderiliyor' || kayit.durum === 'bekliyor')) sonuc.push({ sohbetId, kayit });
      }).catch(yutVeKaydet(`geçmiş okunamadı (${sohbetId})`));
    }
    return sonuc.sort((a, b) => zamanSirasi(a.kayit, b.kayit));
  }

  /** Okundu bildirimi gönderilmemiş gelen mesajlar. */
  okunmamislar(sohbetId: number): Promise<string[]> {
    return this.kayitlarla(sohbetId, (h) => [...h.values()].filter((m) => m.yon === 'gelen' && m.durum !== 'okundu').map((m) => m.mesaj_id));
  }
}
