import { randomUUID } from 'node:crypto';
import { mkdir, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join, win32 } from 'node:path';
import { gunzipSync, gzipSync } from 'node:zlib';
import {
  ACK_UST,
  DOSYA_UST_SINIR,
  DUZENLEME_SURESI_MS,
  gorunmezleriAt,
  grupMu,
  grupSohbeti,
  HATIRLATICI_PARCA_UST,
  IcerikSema,
  ONIZLEME_BICIM,
  ONIZLEME_UST,
  SILME_SURESI_MS,
  sohbetGrubu,
  YANIT_OZET_UST,
  type CihazAnahtari,
  type CihazPaketi,
  type DosyaBilgisi,
  type Icerik,
  type IcerikTuru,
  type ListeKisi,
  type SunucuHataKodu,
  type SunucuMesaj,
  type YanitBilgisi,
} from '@sydv/shared';
import { GORUNTU_UST, goruntuTuru, ILETME_UST, ulasmadi, type GecmisKayit, type Olay, type Yukleme } from '../ortak';
import { AgHatasi, type Ag } from './ag';
import { AnahtarDefteri } from './anahtarlar';
import { kimlikYaz, type Kimlik } from './depo';
import { DUZENLEME_UST, GecmisPaketSema, zamanSirasi, type DepoKayit, type Gecmis, type GecmisPaketi } from './gecmis';
import { yutVeKaydet } from './gunluk';
import type { HatirlaticiDegisimi } from './hatirlatici';
import type { KisiDeposu } from './kisiDeposu';
import { dosyaCoz, dosyaCozBellege, dosyaSifrele, guvenlikNumarasi, paketCoz, paketSifrele, ZarfHatasi } from './kripto';
import { MesajHatti, TOPLU_UST } from './mesajHatti';
import { oturumBozuk, type SignalDepo, type SignalZarfi } from './signal';

/** Bir sohbete bağlı olmayan bildirimin sohbet kimliği: tıklanınca ana pencere açılır. */
export const SOHBETSIZ = 0;

export interface Bildirim {
  sohbetId: number;
  baslik: string;
  metin: string;
  /** Köprü kilitliyken `metin` yerine gösterilir: mesaj içeriği taşımaz. Yoksa `metin` zaten içerik taşımıyordur. */
  kilitliyken?: string;
  /** Hesabın güvenliğiyle ilgili uyarı (yeni giriş isteği, hesaba eklenen cihaz): "Meşgul" durumu bunu susturmaz. */
  onemli?: true;
  /**
   * Yeni mesaj bildirimi: mesaj ana penceredeki listede de görünür (sohbetin okunmamış sayısı arttı). Ana pencere
   * öndeyken çıkmaz; aynı sohbetin yenisi eskisinin yerine geçer ve sohbet okununca kapatılır.
   */
  listede?: true;
}

/** Gönderilmek üzere sıraya alınan dosya. `temizle`: iş bitince (gitse de gitmese de) çağrılır; geçici dosyayı siler. */
export interface GonderilecekDosya {
  id: string;
  yol: string;
  ad: string;
  boyut: number;
  onizleme?: string | undefined;
  temizle?: (() => Promise<void>) | undefined;
}

type YuklemeIsi = GonderilecekDosya & Pick<Yukleme, 'yuzde' | 'durum' | 'hata'> & { iptal: AbortController };

export type Zarf = Extract<SunucuMesaj, { t: 'zarf' }>;

/** Sunucunun kesin yanıtı (izin yok, bulunamadı): yeniden denemek sonucu değiştirmez. Ağ hatası, 5xx ve hız sınırı geçicidir. */
const kesinRet = (e: unknown) => e instanceof AgHatasi && e.kod >= 400 && e.kod < 500 && e.kod !== 401 && e.kod !== 429;
/** Hazırlığı geçici hatayla yarıda kalan zarf bu aralıkla, en çok bu kadar kez yeniden denenir; sonrası yeniden bağlanmaya kalır. */
const ZARF_ERTELEME_MS = 20_000;
const ZARF_DENEME_UST = 5;
const ZARF_UZUN_ERTELEME_MS = 5 * 60_000;
/** Bozuk oturumdan art arda gelen zarflarda oturum bu aralıkta bir kez sıfırlanır (her biri yeni bir ön anahtar harcamasın). */
const ONARIM_ARALIGI_MS = 60_000;
/** Bir partide bundan çok sohbetten mesaj geldiyse (açılıştaki birikim) sohbet başına değil, tek özet bildirim çıkar. */
const BILDIRIM_SOHBET_UST = 3;
/** Düzenleme ve herkesten silme süresine alıcıda eklenen pay: istek sürenin son anında yola çıkmış, sunucuya gecikerek ulaşmış olabilir. */
const SAAT_PAYI_MS = 5 * 60 * 1000;

/**
 * Zarfın sunucuya ulaştığı an. Gelen mesajın zamanı budur; içerikteki zaman gönderenin bildirdiğidir ve ona güvenilmez:
 * ileri tarihli mesajlar sohbetin sonuna yapışıp gerçek mesajları görünen pencerenin dışına iter, geri tarihli mesaj eski
 * yazışmanın arasına girer, düzenleme ve silme süreleri de gönderenin saatine kalırdı.
 */
/** Hatırlatıcı eşitleme mesajının içerik boyu (bayt): şifrelenip zarf sınırına (64 000 karakter) rahatça sığar. */
const HATIRLATICI_PARCA_BAYT = 24_000;

/** Hatırlatıcı değişikliğini zarfa sığan parçalara böler: önce silinenlerin izleri, sonra kayıtlar. */
function hatirlaticiParcalari(d: HatirlaticiDegisimi): HatirlaticiDegisimi[] {
  const parcalar: HatirlaticiDegisimi[] = [];
  let p: HatirlaticiDegisimi = { kayitlar: [], silinenler: [] };
  let boy = 0;
  const ekle = (oge: unknown, koy: () => void) => {
    const bayt = Buffer.byteLength(JSON.stringify(oge));
    const sayi = p.kayitlar.length + p.silinenler.length;
    if (sayi > 0 && (boy + bayt > HATIRLATICI_PARCA_BAYT || sayi >= HATIRLATICI_PARCA_UST)) {
      parcalar.push(p);
      p = { kayitlar: [], silinenler: [] };
      boy = 0;
    }
    koy();
    boy += bayt;
  };
  for (const s of d.silinenler) ekle(s, () => p.silinenler.push(s));
  for (const k of d.kayitlar) ekle(k, () => p.kayitlar.push(k));
  if (p.kayitlar.length + p.silinenler.length > 0) parcalar.push(p);
  return parcalar;
}

function sunucuZamani(z: Zarf): string {
  const t = Date.parse(z.zaman);
  return new Date(Number.isNaN(t) ? Date.now() : t).toISOString();
}

/** Açık oturumun parçaları ve Cekirdek'in kişi listesi / pencere tarafındaki işleri. */
export interface MesajBaglami {
  kimlik: Kimlik;
  ag: Ag;
  gecmis: Gecmis;
  signal: SignalDepo;
  kisiler: KisiDeposu;
  /** Signal oturum durumu her mesajda ilerler: şifreleme ve çözme sunucu mesajlarıyla aynı sırada yürür. */
  sirala: <T>(ad: string, f: () => Promise<T>) => Promise<T>;
  yay: (o: Olay) => void;
  bildirim: (b: Bildirim) => void;
  /** Sohbet penceresi şu an önde olan kişi: bildirim ve okunmamış sayacı atlanır. */
  ondeki: () => number | null;
  /** Bilinmeyen kişinin bilgisini alıp listeye ekler. */
  kisiyiTani: (id: number) => Promise<ListeKisi | null>;
  kisileriYay: () => void;
  gruplariGetir: () => Promise<void>;
  /** Geçmiş içe alındıktan sonra sohbet listesini yeniden kurar. */
  listeyiYenile: () => Promise<void>;
  /** Bütün hatırlatıcılar ve silinenlerin izleri: her geçmiş paketine girer. */
  hatirlaticilar: () => Promise<HatirlaticiDegisimi>;
  /** Kendi öteki bilgisayarımdan gelen hatırlatıcıları birleştirir; yeni eklenen sayısını döndürür. */
  hatirlaticilariBirlestir: (d: { kayitlar?: unknown; silinenler?: unknown }) => Promise<number>;
  /** Gönderilen hatırlatıcı değişikliğini sunucu aldı. */
  hatirlaticiGonderildi: (d: HatirlaticiDegisimi) => void;
}

/** Geçici hatayla ertelenen zarf (bkz. Mesajlasma.zarfiErtele). */
interface Ertelenen {
  z: Zarf;
  /** Sohbetin sonraki zarfları bunu bekler (bkz. oncekiBekliyor). */
  engel: boolean;
  /** Bağlantı kurulduğundan beri kaçıncı erteleme. */
  deneme: number;
  /** İşi bitti, yazıldığı sohbet (değeri) diske işlenemedi: yeniden işlenmez, işlenince onaylanır. */
  islendi?: number;
}

/**
 * Açık oturumdaki uçtan uca şifreli mesajlaşma: gelen zarfların çözülmesi, gönderme, dosyalar, okundu / teslim bilgisi
 * ve geçmiş aktarımı. PIN girilince kurulur, kullanıcı kaldırılınca `kapat` ile bırakılır; kapandıktan sonra
 * yarıda kalmış işler kimliğe, ağa ya da geçmişe dokunamaz.
 */
export class Mesajlasma {
  private kapali = false;
  /** Karşı cihazların kimlik anahtarları (TOFU) ve grup cihaz listeleri. */
  readonly anahtarlar: AnahtarDefteri;
  /** Giden mesaj kuyruğu. */
  private readonly hat: MesajHatti;
  /** Geçici hatayla ertelenen zarflar (zarf kimliğiyle). */
  private readonly ertelenen = new Map<number, Ertelenen>();
  /** Ertelenenleri yeniden deneyecek zamanlayıcı; `kisa`: kısa aralıkla kuruldu. */
  private erteleme: { zamanlayici: NodeJS.Timeout; kisa: boolean } | null = null;
  /** Oturumu sıfırlanan cihazlar ("kullanıcı.cihaz" → zaman). */
  private readonly onarilan = new Map<string, number>();
  /** Çözemeyen alıcı için yeniden gönderilen mesajlar ("mesaj:kullanıcı"): aynı mesaj aynı kişi için bir kez yeniden gider. */
  private readonly yenidenGiden = new Set<string>();
  /** İşlenen partide gelen mesajların bildirimleri: sohbet → son bildirim ve sohbetin okunmamış sayısı. Parti bitince çıkarılır. */
  private readonly partiBildirimleri = new Map<number, { sohbetId: number; baslik: string; metin: string; sayi: number }>();
  /** Kaydedilen mesajların teslim bilgisi: yazanına, mesajın sohbeti diske işlenince gider. */
  private bekleyenTeslimler: { sohbetId: number; kisiId: number; mesajId: string }[] = [];
  /** Gönderilen hatırlatıcı değişiklikleri: mesaj kimliği → parça. Sunucu alınca hatırlatıcı servisine bildirilir. */
  private readonly hatirlaticiOnaylari = new Map<string, HatirlaticiDegisimi>();

  constructor(private readonly b: MesajBaglami) {
    this.anahtarlar = new AnahtarDefteri({
      kimlik: () => this.kimlik,
      kaydet: () => kimlikYaz(this.kimlik),
      kisiAnahtarlari: (id) => this.ag.istek<CihazAnahtari[]>(`/api/anahtarlar/${id}`),
      grupAnahtarlari: async (grupId) => {
        try {
          return await this.ag.istek<CihazAnahtari[]>(`/api/grup/${grupId}/anahtarlar`);
        } catch (e) {
          // Artık üyesi değilim: bekleyen mesajlar gönderilemez.
          if (e instanceof AgHatasi && e.kod === 404) await this.hat.sohbetReddet(grupSohbeti(grupId));
          throw e;
        }
      },
      bilgi: (id, metin) => this.bilgi(id, metin),
      bildirim: (baslik, metin) => this.b.bildirim({ sohbetId: SOHBETSIZ, baslik, metin, onemli: true }),
      yeniCihazlar: (liste) => this.b.yay({ t: 'yeni_cihazlar', liste }),
    });
    this.hat = new MesajHatti({
      ben: () => (this.kapali ? null : { kullanici_id: b.kimlik.kullanici_id, cihaz_id: b.kimlik.cihaz_id }),
      bagli: () => !this.kapali && b.ag.bagli,
      signal: () => (this.kapali ? null : b.signal),
      anahtarlar: (id) => (grupMu(id) ? this.anahtarlar.grupHedefleri(sohbetGrubu(id)) : this.anahtarlar.cihazlar(id)),
      anahtarGetir: (id) =>
        grupMu(id)
          ? this.anahtarlar.grupGetir(sohbetGrubu(id))
          : this.anahtarlar.getir(id).catch(async (e) => {
              // Kişi artık yok ya da beni engelledi: bekleyen mesajlar gönderilemez.
              if (kesinRet(e)) await this.hat.sohbetReddet(id);
              throw e;
            }),
      paketAl: (kul, cihazlar) => this.ag.istek<CihazPaketi[]>(`/api/paket/${kul}`, 'POST', { cihazlar }),
      gonder: (m) => !this.kapali && b.ag.gonder(m),
      sirala: (ad, f) => b.sirala(ad, f),
      durumGuncelle: (sohbetId, mesajId, durum) => this.durumGuncelle(sohbetId, mesajId, durum),
      zamanla: (f, ms) => setTimeout(f, ms),
    });
    // İlk temasta karşı cihazın kimliği sunucunun yayımladığıyla karşılaştırılır.
    b.signal.beklenenKimlik = (kul, cih) => this.anahtarlar.cihaz(kul, cih)?.kimlik_pub;
  }

  private get acik(): MesajBaglami {
    if (this.kapali) throw new Error('Oturum açık değil');
    return this.b;
  }
  private get kimlik() {
    return this.acik.kimlik;
  }
  private get ag() {
    return this.acik.ag;
  }
  private get g() {
    return this.acik.gecmis;
  }
  private get kisiler() {
    return this.b.kisiler;
  }

  /** Oturum kapandı (kullanıcı kaldırıldı): bekleyen gönderimler ve bilinen anahtarlar bırakılır. */
  kapat() {
    this.kapali = true;
    if (this.erteleme) clearTimeout(this.erteleme.zamanlayici);
    this.ertelenen.clear();
    this.b.gecmis.kapat();
    this.hat.temizle();
    this.anahtarlar.temizle();
  }

  /** Program kapanmadan önce sunucuya ulaşmamış mesajlar kuyruğa alınır; bağlanınca gönderilir. */
  async bekleyenleriYukle() {
    for (const { sohbetId, kayit } of await this.g.gonderilmeyenler()) {
      const icerik = this.kayittanIcerik(sohbetId, kayit);
      if (icerik) this.hat.ekle(sohbetId, icerik);
    }
  }

  /** Sunucuya bağlanıldı: ön anahtarlar tamamlanır, bekleyen her şey yeniden denenir. */
  baglandi() {
    // Ertelenenler de baştan, kısa aralıkla denenir.
    for (const e of this.ertelenen.values()) e.deneme = 0;
    this.ertelemeyiKur();
    this.onanahtarTamamla().catch(yutVeKaydet('ön anahtar yükleme'));
    this.hat.hepsiniDene();
  }

  /**
   * Birinin cihaz listesi değişti: anahtarları yenilenir; onun giriş yapmasını bekleyen mesajlar gönderilir. Açık
   * sohbeti "bilgisayarı yok" şeridini günceller (bkz. bilgisayariVar).
   */
  async cihazlarDegisti(kullaniciId: number) {
    this.anahtarlar.grupUnut();
    const liste = await this.anahtarlar.getir(kullaniciId);
    this.b.yay({ t: 'bilgisayar', kisi_id: kullaniciId, var: liste.length > 0 });
    this.alicilariDene();
  }

  /**
   * Kişinin Köprü'ye girmiş bilgisayarı var mı: sohbet açılınca, yazmadan önce sorulur (liste sunucudan alınır; değişince
   * cihazlarDegisti olayla bildirir). Grup sohbetinde ya da sorulamazsa (bağlantı yok, kişi engelledi) null.
   */
  async bilgisayariVar(sohbetId: number): Promise<boolean | null> {
    if (grupMu(sohbetId)) return null;
    try {
      return (await this.anahtarlar.getir(sohbetId)).length > 0;
    } catch {
      return null;
    }
  }

  /**
   * Alıcısının giriş yapmasını bekleyen mesajlar yeniden denenir. Sunucu mesajları kuyruğunun içinden çağrılır:
   * gönderim beklenmez, kuyruğa eklenir.
   */
  alicilariDene() {
    this.hat.alicilariDene();
  }

  /** Sunucu zarfı aldı. */
  gonderildi(mesajId: string) {
    const parca = this.hatirlaticiOnaylari.get(mesajId);
    if (parca) {
      this.hatirlaticiOnaylari.delete(mesajId);
      this.b.hatirlaticiGonderildi(parca);
    }
    return this.hat.gonderildi(mesajId);
  }

  /** Sunucu zarfı reddetti. */
  reddedildi(mesajId: string, kod?: SunucuHataKodu) {
    return this.hat.reddedildi(mesajId, kod);
  }

  /* ---------- Sunucudan gelenler ---------- */

  /**
   * Art arda gelen zarflar (en çok ACK_UST) tek işte işlenir. Önce geçmişe eklenenler, sonra Signal durumu bir kez diske
   * işlenir, ardından hepsi tek mesajla onaylanır. Bu sıra bozulmadıkça yarıda kesilen parti (program kapandı, elektrik
   * gitti) mesaj kaybettirmez: onaylanmayan zarflar yeniden gelir, geçmişte olan ikinci kez kaydedilmez.
   * Geçmişi diske işlenemeyen sohbetin zarfları ertelenir. Durum yazılamazsa hiçbiri onaylanmaz; sunucu sonraki
   * bağlanışta yeniden gönderir.
   */
  async zarflariIsle(zarflar: Zarf[]) {
    if (this.kapali) return;
    const { signal } = this.acik;
    const onay: number[] = [];
    await signal.tekYazmayla(async () => {
      // Biri işlenemezse (ör. geçmişe yazılamadı) yalnızca o onaylanmaz; öteki sohbetler etkilenmez.
      const islenenler: { z: Zarf; sohbetId: number }[] = [];
      for (const z of zarflar) {
        const sohbetId = await this.zarfIsle(z).catch(yutVeKaydet(`zarf işlenemedi (${z.id})`));
        if (typeof sohbetId === 'number') islenenler.push({ z, sohbetId });
      }
      // Bildirimler durumun diske yazılmasını beklemez.
      this.bildirimleriCikar();
      if (this.kapali) return;
      const islenemeyen = await this.g.diskeIsle();
      if (this.kapali) return;
      const teslimler = this.bekleyenTeslimler;
      this.bekleyenTeslimler = teslimler.filter((t) => islenemeyen.has(t.sohbetId));
      for (const t of teslimler)
        if (!islenemeyen.has(t.sohbetId)) this.hat.teslimEt(t.kisiId, t.mesajId, this.teslimIcerigi, grupMu(t.sohbetId) ? sohbetGrubu(t.sohbetId) : undefined);
      for (const { z, sohbetId } of islenenler) {
        if (islenemeyen.has(sohbetId)) {
          this.zarfiErtele(z, { engel: false, islendi: sohbetId });
          continue;
        }
        this.ertelenen.delete(z.id);
        await signal.yarimSil(z.id);
        onay.push(z.id);
      }
    });
    if (!this.kapali && onay.length > 0) this.ag.gonder({ t: 'ack', zarf_idler: onay });
  }

  /**
   * Gelen zarf: tanınmayan cihazdan gelen, çözülemeyen, taklit edilmiş ya da üyesi olmadığım gruba ait mesaj işlenmeden
   * atılır. İşi biten zarfın yazıldığı sohbeti döner (o sohbet diske işlenince onaylanır); ertelenen zarfta null.
   */
  private async zarfIsle(z: Zarf): Promise<number | null> {
    if (this.kapali) return null;
    // Yalnızca diske işlenmesi kalmıştı. İkinci kez işlenseydi, kullanıcının bu arada sildiği mesaj geri gelirdi.
    const islendi = this.ertelenen.get(z.id)?.islendi;
    if (islendi !== undefined) return islendi;
    const kendi = z.gonderen_kullanici_id === this.kimlik.kullanici_id;
    const sohbetId = this.zarfinSohbeti(z, kendi);
    if (this.oncekiBekliyor(z, sohbetId)) {
      this.zarfiErtele(z);
      return null;
    }
    let yazilan = sohbetId;
    // Çözmeden önce gereken sunucu bilgileri alınır: Signal durumu bir kez ilerleyince aynı zarf yeniden çözülemez.
    let taniniyor: boolean;
    try {
      // Önceki denemede çözülmüş zarfın göndereni o zaman doğrulandı; cihazı bu arada kapatılmış olabilir.
      const cozuldu = this.acik.signal.yarimAl(z.id) !== undefined;
      taniniyor = (cozuldu || (await this.gonderenTaniniyor(z))) && (await this.grupTaniniyor(z));
    } catch (e) {
      yutVeKaydet(`zarf ertelendi (${z.id})`)(e);
      this.zarfiErtele(z);
      return null;
    }
    const icerik = taniniyor ? await this.icerigiCoz(z, kendi) : null;
    if (icerik) {
      // Grup mesajının teslim ve okundu bilgisi kişisel kanaldan gelir; işlendiği sohbet gruptur.
      if ('grup' in icerik && icerik.grup !== undefined) yazilan = grupSohbeti(icerik.grup);
      if (yazilan !== sohbetId && this.oncekiBekliyor(z, yazilan)) {
        this.zarfiErtele(z, { engel: false });
        return null;
      }
      try {
        await this.gelenIsleyici(sohbetId, kendi, icerik.gonderen_kullanici_id, z.gonderen_cihaz_id, sunucuZamani(z))[icerik.tur](icerik as never);
      } catch (e) {
        yutVeKaydet(`zarf ertelendi (${z.id})`)(e);
        // Yalnızca disk hatası sohbeti bekletir: işlenirken programda hata çıkaran bir mesaj sohbeti tıkayamamalı.
        this.zarfiErtele(z, { engel: typeof (e as NodeJS.ErrnoException).syscall === 'string' });
        return null;
      }
    }
    this.ertelenen.delete(z.id);
    // İşlenen de atılan da onaylanır; yoksa her bağlanışta yeniden gelir.
    return yazilan;
  }

  /**
   * Sohbetin daha önce gelmiş bir zarfı erteleniyor mu. Sonrakiler onu bekler: mesajdan önce işlenen silme ya da
   * düzenleme hedefini bulamaz, onaylanıp kaybolurdu; mesaj da sonradan silinmemiş haliyle belirirdi.
   */
  private oncekiBekliyor(z: Zarf, sohbetId: number): boolean {
    for (const e of this.ertelenen.values())
      if (e.engel && e.z.id < z.id && this.zarfinSohbeti(e.z, e.z.gonderen_kullanici_id === this.kimlik.kullanici_id) === sohbetId) return true;
    return false;
  }

  /** Sessize alınan sohbet bildirim çıkarmaz; okunmamış sayısı yine artar. */
  private sessiz(sohbetId: number) {
    return !!this.kimlik.sessiz?.includes(sohbetId);
  }

  /**
   * Partide biriken yeni mesaj bildirimleri: sohbet başına bir bildirim (sohbette birden çok okunmamış varsa sayısıyla,
   * son mesajın metniyle); çok sohbetten geldiyse hepsi için tek özet. Birikim açılışta yüzlerce bildirim açmaz.
   * Sayı sohbetin okunmamış toplamıdır: bildirim, aynı sohbetin önceki bildiriminin yerine geçer (bkz. Bildirim.listede).
   */
  private bildirimleriCikar() {
    const l = [...this.partiBildirimleri.values()];
    this.partiBildirimleri.clear();
    if (this.kapali) return;
    if (l.length > BILDIRIM_SOHBET_UST) {
      const toplam = l.reduce((t, b) => t + b.sayi, 0);
      return this.b.bildirim({ sohbetId: SOHBETSIZ, baslik: 'Yeni mesajlar', metin: `${l.length} sohbette ${toplam} yeni mesaj`, listede: true });
    }
    for (const { sayi, ...b } of l)
      this.b.bildirim(
        sayi > 1
          ? { ...b, metin: `${sayi} yeni mesaj — ${b.metin}`, kilitliyken: `${sayi} yeni mesaj`, listede: true }
          : { ...b, kilitliyken: 'Yeni mesaj', listede: true },
      );
  }

  /**
   * Hazırlık (ağ, sunucu) ya da işleme (kilitli dosya, dolu disk) yarıda kaldı: zarf onaylanmaz, sunucuda kalır.
   * Ertelenenler birlikte, geliş sırasıyla yeniden denenir: önce kısa aralıkla, düzelmezse seyrek (kullanıcı diskte
   * yer açana dek). Program kapanırsa sunucu sonraki bağlanışta yeniden gönderir.
   */
  private zarfiErtele(z: Zarf, s: Pick<Ertelenen, 'engel' | 'islendi'> = { engel: true }) {
    if (this.kapali) return;
    const deneme = (this.ertelenen.get(z.id)?.deneme ?? 0) + 1;
    this.ertelenen.set(z.id, { z, deneme, ...s });
    this.ertelemeyiKur(deneme <= ZARF_DENEME_UST);
  }

  /** `kisa`: ertelenenlerden biri kısa aralıkla denenecek; uzun aralığı bekleyen zamanlayıcı öne alınır. */
  private ertelemeyiKur(kisa = [...this.ertelenen.values()].some((e) => e.deneme <= ZARF_DENEME_UST)) {
    if (this.kapali || this.ertelenen.size === 0) return;
    if (this.erteleme) {
      if (this.erteleme.kisa || !kisa) return;
      clearTimeout(this.erteleme.zamanlayici);
    }
    const dene = () => {
      this.erteleme = null;
      void this.b.sirala('ertelenen zarflar', () => this.ertelenenleriDene()).catch(yutVeKaydet('ertelenen zarflar'));
    };
    this.erteleme = { kisa, zamanlayici: setTimeout(dene, kisa ? ZARF_ERTELEME_MS : ZARF_UZUN_ERTELEME_MS) };
  }

  private async ertelenenleriDene() {
    const l = [...this.ertelenen.values()].map((e) => e.z).sort((a, b) => a.id - b.id);
    try {
      for (let i = 0; i < l.length; i += ACK_UST) await this.zarflariIsle(l.slice(i, i + ACK_UST));
    } finally {
      // Yarıda kalırsa (durum yazılamadı) sırası gelmeyenler zamanlayıcısız kalmasın.
      this.ertelemeyiKur();
    }
  }

  /** Gönderen cihazın anahtarı biliniyor mu; bilinmiyorsa bir kez sunucudan alınır (arkadaş olmayan / kaldırılmış cihaz tanınmaz). */
  private async gonderenTaniniyor(z: Zarf): Promise<boolean> {
    const anahtar = () => this.anahtarlar.cihaz(z.gonderen_kullanici_id, z.gonderen_cihaz_id);
    if (anahtar()) return true;
    // Grup mesajında anahtar gruptan alınır: engelli olduğum bir üyenin kişisel anahtarları bana verilmez.
    await (z.grup_id !== undefined ? this.anahtarlar.grupGetir(z.grup_id) : this.anahtarlar.getir(z.gonderen_kullanici_id)).catch((e) => {
      // Kesin ret: gönderen tanınmıyor, zarf atılır. Geçici hata yukarı çıkar; zarf sonra yeniden denenir.
      if (!kesinRet(e)) throw e;
      yutVeKaydet('gönderen anahtarı')(e);
    });
    return !!anahtar();
  }

  /** Grup zarfının grubu biliniyor mu; yeni eklendiğim bir gruptan ilk mesaj olabilir, bir kez sunucudan sorulur. */
  private async grupTaniniyor(z: Zarf): Promise<boolean> {
    if (z.grup_id === undefined || this.kisiler.grup(z.grup_id)) return true;
    await this.b.gruplariGetir();
    return !!this.kisiler.grup(z.grup_id);
  }

  private async zarfiCoz(z: Zarf, kendi: boolean): Promise<string> {
    const { signal, kimlik } = this.acik;
    // Önceki denemede çözülmüş ama işlenememişse içeriği saklıdır.
    const yarim = signal.yarimAl(z.id);
    if (yarim !== undefined) return yarim;
    const sifreli = JSON.parse(z.govde) as SignalZarfi;
    const acik = await signal.coz(sifreli, z.gonderen_kullanici_id, z.gonderen_cihaz_id, kimlik.kullanici_id, kimlik.cihaz_id).catch(async (e) => {
      if (oturumBozuk(e)) await this.oturumuOnar(z, kendi).catch(yutVeKaydet('oturum onarımı'));
      throw e;
    });
    const icerik = new TextDecoder().decode(acik);
    await signal.yarimSakla(z.id, icerik);
    return icerik;
  }

  /** Zarfı çözer, biçimini ve zarfla uyuşmasını denetler; çözülemeyen ya da taklit edilmiş mesajda null. */
  private async icerigiCoz(z: Zarf, kendi: boolean): Promise<Icerik | null> {
    const kimlik = this.kimlik;
    try {
      // Yazışılan kişi her şeyi gönderebilir: biçime uymayan içerik işlenmeden atılır.
      const ayrik = IcerikSema.safeParse(JSON.parse(await this.zarfiCoz(z, kendi)));
      if (!ayrik.success) return null;
      const icerik = ayrik.data;
      // Signal göndereni doğruladı; içerikteki gönderen ve sohbet de sunucunun bildirdiğiyle uyuşmalı.
      // Grup mesajında içerikteki grup zarftakiyle aynı olmalı: sunucu kişisel mesajı gruba (ya da tersini) taşıyamaz.
      const beklenenSohbet = kendi ? z.sohbet_kullanici_id : kimlik.kullanici_id;
      const uyusuyor =
        icerik.gonderen_kullanici_id === z.gonderen_kullanici_id &&
        icerik.grup_id === z.grup_id &&
        (z.grup_id !== undefined || icerik.sohbet_kullanici_id === beklenenSohbet);
      return uyusuyor ? icerik : null;
    } catch (e) {
      // Sessizce atılmaz: günlükte iz kalır.
      yutVeKaydet(`zarf çözülemedi (gönderen ${z.gonderen_kullanici_id}.${z.gonderen_cihaz_id})`)(e);
      return null;
    }
  }

  /**
   * Zarf çözülemedi: gönderen cihazla oturum bozulmuş demektir. Oturum bırakılır (sonraki gönderimde yenisi kurulur) ve
   * gönderenden mesajı yeniden göndermesi istenir; istek yeni oturumu da kurar. Kendi diğer cihazımdan gelen kopya
   * yeniden istenmez.
   */
  private async oturumuOnar(z: Zarf, kendi: boolean) {
    const ad = `${z.gonderen_kullanici_id}.${z.gonderen_cihaz_id}`;
    const simdi = Date.now();
    if (simdi - (this.onarilan.get(ad) ?? 0) > ONARIM_ARALIGI_MS) {
      this.onarilan.set(ad, simdi);
      await this.acik.signal.oturumSil(z.gonderen_kullanici_id, z.gonderen_cihaz_id);
    }
    if (kendi) return;
    // Bu iş sunucu mesajları kuyruğunun içinden gelir; gönderim beklenmez (yoksa kilitlenir).
    void this.hat.gonder(
      z.gonderen_kullanici_id,
      this.icerikOlustur(z.gonderen_kullanici_id, {
        tur: 'cozulemedi',
        hedef_mesaj_id: z.mesaj_id,
        cihaz_id: z.gonderen_cihaz_id,
        ...(z.grup_id !== undefined && { grup: z.grup_id }),
      }),
    );
  }

  /** Mesajın düştüğü sohbet (içeriğin zarfla uyuştuğunu `icerigiCoz` denetler). */
  private zarfinSohbeti(z: Zarf, kendi: boolean): number {
    if (z.grup_id !== undefined) return grupSohbeti(z.grup_id);
    return kendi ? z.sohbet_kullanici_id : z.gonderen_kullanici_id;
  }

  /**
   * Gelen içerik türü → işleyici. Yeni bir içerik türü eklendiğinde TypeScript burada işleyici ister;
   * başka hiçbir yerde dallanma yoktur. `zaman`: zarfın sunucuya ulaştığı an (bkz. sunucuZamani).
   */
  private gelenIsleyici(
    sohbetId: number,
    kendi: boolean,
    gonderen: number,
    gonderenCihaz: number,
    zaman: string,
  ): { [T in Icerik['tur']]: (i: Extract<Icerik, { tur: T }>) => Promise<void> } {
    const g = this.g;
    const grupta = grupMu(sohbetId);
    /**
     * Başkasının düzenleme ya da silme isteği: hedef onun yazdığı bir mesaj olmalı ve istek, mesaj sunucuya ulaştıktan
     * sonraki `sure` içinde gelmiş olmalı. Süreyi gönderen program da denetler; burada yeniden denetlenir ki değiştirilmiş
     * bir program eski mesajları sonradan değiştiremesin. Kendi diğer bilgisayarımın isteğinde süre aranmaz: hedef bu
     * bilgisayarın saatiyle kaydedilmiş bir mesajım olabilir.
     */
    const hedefUygun = async (mesajId: string, sure: number) => {
      const hedef = await g.bul(sohbetId, mesajId);
      if (!hedef || (grupta && !kendi && hedef.gonderen !== gonderen)) return false;
      return kendi || Date.parse(zaman) - Date.parse(hedef.zaman) <= sure + SAAT_PAYI_MS;
    };
    return {
      teslim: async (i) => {
        // Kendi diğer cihazımın gönderdiği teslim bilgisi bu cihaz için anlamsız. Grup zarfıyla teslim/okundu gelmez.
        if (kendi || grupta) return;
        if (i.grup !== undefined) return this.uyeDurumu(i.grup, gonderen, i.mesaj_idler, 'teslim');
        await this.yondekileriIlerlet(sohbetId, i.mesaj_idler, 'giden', 'teslim');
      },
      okundu: async (i) => {
        if (grupta) return;
        if (i.grup !== undefined) {
          if (!kendi) return this.uyeDurumu(i.grup, gonderen, i.mesaj_idler, 'okundu');
          // Grubu kendi diğer cihazımda okudum.
          return this.otekiBilgisayardaOkundu(grupSohbeti(i.grup), i.mesaj_idler);
        }
        // Karşı taraf okudu → giden mesajlarım; kendi diğer cihazımda okudum → gelen mesajlar.
        if (kendi) return this.otekiBilgisayardaOkundu(sohbetId, i.mesaj_idler);
        await this.yondekileriIlerlet(sohbetId, i.mesaj_idler, 'giden', 'okundu');
      },
      // Karşı cihaz mesajımı çözemedi: mesajı şifreleyen cihaz bensem, sunucuya ulaşmış kaydı bir kez yeniden gönderirim.
      // Grup mesajı gruba yeniden gider; mesajı almış olanlar ikinci kopyayı kaydetmez.
      cozulemedi: async (i) => {
        if (kendi || grupta || i.cihaz_id !== this.kimlik.cihaz_id) return;
        const hedef = i.grup !== undefined ? grupSohbeti(i.grup) : sohbetId;
        const anahtar = `${i.hedef_mesaj_id}:${gonderen}`;
        const kayit = await g.bul(hedef, i.hedef_mesaj_id);
        if (!kayit || kayit.yon !== 'giden' || ulasmadi(kayit.durum) || this.yenidenGiden.has(anahtar)) return;
        const icerik = this.kayittanIcerik(hedef, kayit);
        if (!icerik) return;
        this.yenidenGiden.add(anahtar);
        void this.hat.gonder(hedef, icerik);
      },
      // Yalnızca kendi cihazımdan, bu cihaz için gelen paket işlenir. İndirme sunucu mesajları kuyruğunu bekletmesin diye ayrı yürür.
      gecmis: async (i) => {
        const ben = this.kimlik;
        if (!kendi || sohbetId !== ben.kullanici_id || i.hedef_cihaz_id !== ben.cihaz_id) return;
        void this.gecmisIceAl(i.dosya, i.tasinma ? gonderenCihaz : null).catch((e) => {
          yutVeKaydet('geçmiş aktarımı')(e);
          this.b.bildirim({
            sohbetId: SOHBETSIZ,
            baslik: 'Mesaj geçmişi aktarılamadı',
            metin: 'Diğer bilgisayarınızda Ayarlar → Bilgisayarlarım → Geçmişi yeniden gönder ile yeniden deneyebilirsiniz.',
          });
        });
      },
      // Kendi öteki bilgisayarımda hatırlatıcılar değişti. Dosya o an okunamazsa zarf ertelenir.
      hatirlatici: async (i) => {
        const ben = this.kimlik;
        if (!kendi || sohbetId !== ben.kullanici_id || gonderenCihaz === ben.cihaz_id) return;
        await this.b.hatirlaticilariBirlestir(i);
      },
      // Uzun süre kapalı kalan öteki bilgisayarım kaçırdığı mesajları istiyor. Bu bilgisayarda henüz "Tanıyorum" denmemiş
      // bilgisayara geçmiş gönderilmez. Paketin hazırlanması sunucu mesajları kuyruğunu bekletmesin diye ayrı yürür.
      gecmis_iste: async (i) => {
        const ben = this.kimlik;
        if (!kendi || sohbetId !== ben.kullanici_id || gonderenCihaz === ben.cihaz_id) return;
        if (this.anahtarlar.yeniCihazlar().includes(gonderenCihaz)) return;
        void this.gecmisAktar(gonderenCihaz, { sonra: i.sonra }).catch(yutVeKaydet('eksik geçmişin gönderilmesi'));
      },
      metin: async (i) =>
        this.gelenKaydet(sohbetId, kendi, i, zaman, { metin: i.metin, ...(await this.yanitAlani(sohbetId, i.yanit)), ...(i.iletildi && { iletildi: true }) }, i.metin.slice(0, 200)),
      dosya: (i) => this.gelenKaydet(sohbetId, kendi, i, zaman, { ...dosyaAlanlari(i.dosya), ...(i.iletildi && { iletildi: true }) }, `Dosya: ${i.dosya.ad}`),
      // Düzenlemedeki gibi yalnızca mesajı yazan siler ('giden' / 'gelen' denetimi geçmişte; grupta 'gelen' mesajlar farklı
      // kişilerindir, yazan üye aranır), gönderdikten sonraki 24 saat içinde. Bildirim çıkmaz.
      sil: async (i) => {
        if (!(await hedefUygun(i.hedef_mesaj_id, SILME_SURESI_MS))) return;
        if (await g.herkestenSil(sohbetId, i.hedef_mesaj_id, kendi ? 'giden' : 'gelen')) await this.silmeyiDuyur(sohbetId, i.hedef_mesaj_id, true);
      },
      // Yalnızca gönderenin kendi mesajı değişir: karşı taraf ancak 'gelen', kendi diğer cihazım ancak 'giden' mesajı düzenleyebilir;
      // gönderdikten sonraki 15 dakika içinde. Bildirim çıkmaz, okunmamış sayılmaz.
      duzenle: async (i) => {
        if (!(await hedefUygun(i.hedef_mesaj_id, DUZENLEME_SURESI_MS))) return;
        await this.duzenlemeyiUygula(sohbetId, i.hedef_mesaj_id, kendi ? 'giden' : 'gelen', i.metin, zaman);
      },
      ifade: async (i) => {
        const ifadeler = await g.ifade(sohbetId, i.hedef_mesaj_id, kendi ? 'ben' : grupta ? String(gonderen) : 'karsi', i.ifade, zaman);
        if (!ifadeler) return;
        this.b.yay({ t: 'mesaj_ifade', kisi_id: sohbetId, mesaj_id: i.hedef_mesaj_id, ifadeler });
        // Grupta bırakanın adı listedeki satırda ve bildirimde yazar.
        const kisi = kendi ? undefined : grupta ? await this.b.kisiyiTani(gonderen) : this.kisiler.get(sohbetId);
        await this.ozetiTazele(sohbetId);
        // Karşı taraf benim mesajıma ifade bıraktıysa haber verilir (okunmamış sayılmaz).
        const hedef = await g.bul(sohbetId, i.hedef_mesaj_id);
        if (kendi || !i.ifade || hedef?.yon !== 'giden' || this.b.ondeki() === sohbetId || this.sessiz(sohbetId)) return;
        const ad = kisi ? `${kisi.ad} ${kisi.soyad}` : '';
        this.b.bildirim({
          sohbetId,
          baslik: grupta ? (this.kisiler.grup(sohbetGrubu(sohbetId))?.ad ?? 'Grup') : ad || 'Yeni ifade',
          metin: `${grupta && ad ? `${ad} mesajınıza` : 'Mesajınıza'} ${i.ifade} bıraktı: ${ozet(hedef)}`,
          kilitliyken: 'Mesajınıza ifade bırakıldı',
        });
      },
    };
  }

  /**
   * Kendi öteki bilgisayarımda okudum: mesajlar burada da okundu olur, okunmamış sayısı geçmişte okunmamış kalanlara
   * iner (o arada gelip orada henüz okunmamış olanlar sayılmaya devam eder). Sayı sıfırlanınca bildirim kapanır, simge
   * söner (ana süreç, kişi listesi olayıyla).
   */
  private async otekiBilgisayardaOkundu(sohbetId: number, mesajIdler: string[]) {
    await this.yondekileriIlerlet(sohbetId, mesajIdler, 'gelen', 'okundu');
    this.kisiler.okunmamisSinirla(sohbetId, (await this.g.okunmamislar(sohbetId)).length);
    this.b.kisileriYay();
  }

  /** Sohbetteki verilen mesajlardan `yon` yönünde olanların durumunu ilerletir. */
  private async yondekileriIlerlet(sohbetId: number, mesajIdler: string[], yon: 'gelen' | 'giden', durum: 'teslim' | 'okundu') {
    for (const id of mesajIdler) if ((await this.g.bul(sohbetId, id))?.yon === yon) await this.durumGuncelle(sohbetId, id, durum);
  }

  /** Listedeki satır sohbetin son hareketine göre yeniden kurulur (silme, düzenleme, ifade). */
  private async ozetiTazele(sohbetId: number) {
    this.kisiler.ozetAyarla(sohbetId, await this.g.sonu(sohbetId));
    this.b.kisileriYay();
  }

  /** Silinen mesaj pencerelere ve listeye bildirilir. */
  private async silmeyiDuyur(sohbetId: number, mesajId: string, herkesten: boolean) {
    this.b.yay({ t: 'mesaj_silindi', kisi_id: sohbetId, mesaj_id: mesajId, herkesten });
    await this.ozetiTazele(sohbetId);
  }

  private async duzenlemeyiUygula(sohbetId: number, mesajId: string, yon: 'giden' | 'gelen', metin: string, zaman: string): Promise<boolean> {
    if (!(await this.g.duzenle(sohbetId, mesajId, yon, metin, zaman))) return false;
    this.b.yay({ t: 'mesaj_duzenle', kisi_id: sohbetId, mesaj_id: mesajId, metin, duzenlendi: zaman });
    await this.ozetiTazele(sohbetId);
    return true;
  }

  /** Yanıtlanan mesajın geçmiş kaydındaki alıntısı: bu bilgisayardaki asıl mesajdan kurulur. */
  private alinti(hedef: DepoKayit, grupta: boolean): NonNullable<DepoKayit['yanit']> {
    const ben = hedef.yon === 'giden';
    return {
      mesaj_id: hedef.mesaj_id,
      ozet: hedef.silindi ? '' : ozet(hedef),
      kimden: ben ? 'ben' : 'karsi',
      ...(grupta && !ben && hedef.gonderen !== undefined && { kimden_id: hedef.gonderen }),
    };
  }

  /**
   * Gelen mesajdaki yanıt bilgisi → geçmiş kaydı. Alıntının metni ve kimin yazdığı gönderenin bildirdiğidir; asıl mesaj bu
   * bilgisayardaysa alıntı ondan kurulur: değiştirilmiş bir program, kimsenin yazmadığı bir sözü "şunu yazmıştınız" diye
   * gösteremesin. Asıl mesaj burada yoksa (silinmiş, geçmiş aktarılmamış, sohbete sonradan katılmışım) bildirilen alıntı
   * `yok` işaretiyle saklanır; pencere doğrulanamadığını söyler.
   */
  private async yanitAlani(sohbetId: number, y: YanitBilgisi | undefined): Promise<Partial<DepoKayit>> {
    if (!y) return {};
    const grupta = grupMu(sohbetId);
    const hedef = await this.g.bul(sohbetId, y.mesaj_id);
    if (hedef && hedef.yon !== 'bilgi') return { yanit: this.alinti(hedef, grupta) };
    const ben = y.gonderen_kullanici_id === this.kimlik.kullanici_id;
    return { yanit: { mesaj_id: y.mesaj_id, ozet: y.ozet, kimden: ben ? 'ben' : 'karsi', ...(grupta && !ben && { kimden_id: y.gonderen_kullanici_id }), yok: true } };
  }

  private sohbeteEkle(sohbetId: number, son?: GecmisKayit) {
    this.kisiler.sohbeteEkle(sohbetId, son);
    this.b.kisileriYay();
  }

  /**
   * Gelen metin ya da dosya: geçmişe yazılır, listeye eklenir, gerekirse bildirim çıkar. `sunucuda`: zarfın sunucuya
   * ulaştığı an; başkasının mesajında zaman budur (gönderenin bildirdiğine güvenilmez). Öteki bilgisayarımda yazdığım
   * mesaj orada yazıldığı anla durur: alıcısını beklemiş mesaj iki bilgisayarımda farklı saatle görünmesin. Sunucuya
   * ulaştığı andan sonrası olamaz: oradaki saat ileriyse sunucunun zamanı geçerlidir.
   */
  private async gelenKaydet(sohbetId: number, kendi: boolean, i: Icerik, sunucuda: string, alanlar: Partial<DepoKayit>, bildirimMetni: string) {
    const grupta = grupMu(sohbetId);
    const zaman = kendi && Date.parse(i.zaman) < Date.parse(sunucuda) ? i.zaman : sunucuda;
    const kayit: DepoKayit = {
      mesaj_id: i.mesaj_id,
      yon: kendi ? 'giden' : 'gelen',
      zaman,
      durum: 'gonderildi',
      ...(grupta && !kendi && { gonderen: i.gonderen_kullanici_id }),
      ...alanlar,
    };
    const yeni = await this.g.kaydet(sohbetId, kayit);
    // Teslim bilgisi grup mesajında da kişisel kanaldan gider, grubu belirterek.
    if (!kendi) this.bekleyenTeslimler.push({ sohbetId, kisiId: i.gonderen_kullanici_id, mesajId: i.mesaj_id });
    if (!yeni) return; // aynı mesaj ikinci kez geldi
    const kisi = await this.b.kisiyiTani(grupta ? i.gonderen_kullanici_id : sohbetId);
    this.sohbeteEkle(sohbetId, kayit);
    this.b.yay({ t: 'mesaj', kisi_id: sohbetId, kayit });
    if (kendi || this.b.ondeki() === sohbetId) return;
    this.kisiler.okunmamisArtir(sohbetId);
    this.b.kisileriYay();
    if (this.sessiz(sohbetId)) return;
    const ad = kisi ? `${kisi.ad} ${kisi.soyad}` : '';
    // Bildirim parti bitince çıkar: aynı sohbetten art arda gelenler tek bildirimde birleşir.
    this.partiBildirimleri.set(sohbetId, {
      sohbetId,
      baslik: grupta ? (this.kisiler.grup(sohbetGrubu(sohbetId))?.ad ?? 'Grup') : ad || 'Yeni mesaj',
      metin: grupta && ad ? `${ad}: ${bildirimMetni}` : bildirimMetni,
      sayi: this.kisiler.okunmamisSayisi(sohbetId),
    });
  }

  private teslimIcerigi = (kisiId: number, ids: string[], grup?: number) =>
    this.icerikOlustur(kisiId, { tur: 'teslim', mesaj_idler: ids, ...(grup !== undefined && { grup }) });

  /** Bir üye gruba gönderdiğim mesajları aldı ya da okudu: üye üye kaydedilir, herkes tamamlayınca mesajın tiki ilerler. */
  private async uyeDurumu(grupId: number, uyeId: number, mesajIdler: string[], durum: 'teslim' | 'okundu') {
    const s = grupSohbeti(grupId);
    for (const id of mesajIdler) {
      const yeni = await this.g.uyeDurum(s, id, uyeId, durum);
      if (yeni) this.b.yay({ t: 'mesaj_uyeler', kisi_id: s, mesaj_id: id, uyeler: yeni });
      // Önceki denemede üyenin durumu yazılmış, mesajınki yazılamamış olabilir: mesajın durumuna her seferinde bakılır.
      const uyeler = yeni ?? (await this.g.bul(s, id))?.uyeler;
      if (!uyeler) continue;
      const digerleri = await this.anahtarlar.grupDigerUyeleri(grupId, yutVeKaydet('grup anahtarları'));
      if (digerleri.length === 0) continue;
      if (digerleri.every((u) => uyeler[u] === 'okundu')) await this.durumGuncelle(s, id, 'okundu');
      else if (digerleri.every((u) => uyeler[u])) await this.durumGuncelle(s, id, 'teslim');
    }
  }

  /**
   * Sohbete bilgi satırı düşer (anahtar değişti, yeni cihaz, çoklu sohbete katılan ve ayrılan); okunmamış sayılmaz,
   * bildirimi çıkmaz. Sohbeti olmayan kişi için yazılmaz.
   */
  async bilgi(sohbetId: number, metin: string) {
    if (!grupMu(sohbetId) && !this.kisiler.has(sohbetId)) return;
    const kayit: GecmisKayit = { mesaj_id: randomUUID(), yon: 'bilgi', zaman: new Date().toISOString(), durum: 'gonderildi', metin };
    await this.g.kaydet(sohbetId, kayit);
    this.b.yay({ t: 'mesaj', kisi_id: sohbetId, kayit });
  }

  /* ---------- Geçmiş aktarımı ---------- */

  /**
   * Bu cihazdaki mesaj geçmişini başka bir cihazıma aktarır. Geçmiş tek pakette sıkıştırılıp tek kullanımlık anahtarla
   * şifrelenir ve sunucuya dosya olarak yüklenir; anahtar yalnızca hedef cihaza uçtan uca şifreli mesajla gider.
   * Sunucu paketi açamaz; paket diğer dosyalar gibi 30 gün sonra silinir. Aktarılan mesaj sayısını döndürür.
   * `sonra`: yalnızca bu andan sonraki mesajlar (uzun süre kapalı kalan bilgisayarın eksiği). `tasinma`: bu bilgisayar
   * artık kullanılmayacak; gönderilememiş mesajlar da gider ve hedef, paketi içe alınca buradaki oturumu kapatır
   * (aktarılacak mesaj olmasa da paket gider: kapanışı o başlatır).
   */
  async gecmisAktar(cihazId: number, s: { tasinma?: boolean | undefined; sonra?: string | undefined } = {}): Promise<number> {
    const ben = this.kimlik;
    if (cihazId === ben.cihaz_id) throw new Error('Geçmiş zaten bu bilgisayarda');
    const paket: GecmisPaketi = { surum: 1, sohbetler: [] };
    for (const id of await this.g.sohbetIdleri()) {
      const kayitlar = await this.g.aktarilacak(id, { ulasmayanlar: s.tasinma, sonra: s.sonra });
      if (kayitlar.length > 0) paket.sohbetler.push({ id, kayitlar });
    }
    const sayi = paket.sohbetler.reduce((t, s) => t + s.kayitlar.length, 0);
    // Hatırlatıcılar her pakette gider (alan, kendisindekilerle birleştirir). Okunamazlarsa aktarım yapılmaz (taşınmada
    // eski oturum da kapanmaz); kullanıcı "Geçmişi yeniden gönder" ile yeniden dener.
    const h = await this.b.hatirlaticilar();
    if (sayi === 0 && !s.tasinma && h.kayitlar.length === 0 && h.silinenler.length === 0) return 0;
    paket.hatirlaticilar = h.kayitlar;
    paket.hatirlatici_silinenler = h.silinenler;
    const { anahtar, sifreli } = paketSifrele(gzipSync(Buffer.from(JSON.stringify(paket))));
    if (sifreli.length > DOSYA_UST_SINIR) throw new Error('Geçmiş tek seferde aktarılamayacak kadar büyük');
    const { dosya_id } = await this.ag.ikiliGonder<{ dosya_id: string }>('/api/dosya', 'POST', sifreli, 'application/octet-stream');
    // Yeni onaylanan cihazın anahtarı henüz bilinmiyor olabilir.
    const cihazlar = await this.anahtarlar.getir(ben.kullanici_id);
    if (!cihazlar.some((c) => c.cihaz_id === cihazId)) throw new Error('Bu bilgisayar hesabınızda onaylı değil');
    const icerik = this.icerikOlustur(ben.kullanici_id, { tur: 'gecmis', hedef_cihaz_id: cihazId, dosya: { dosya_id, anahtar }, ...(s.tasinma && { tasinma: true }) });
    // Gitmeyen paket (bağlantı yok, anahtar alınamadı, disk hatası) yalnızca bellekteki kuyrukta bekler: Ayarlar
    // "gönderildi" dememeli. Alan bilgisayar aynı mesajı iki kez kaydetmez; yeniden göndermek zararsızdır.
    if (!(await this.hat.gonder(ben.kullanici_id, icerik))) throw new Error('Geçmiş şu an gönderilemedi. Köprü açık kaldıkça kendiliğinden yeniden dener.');
    return sayi;
  }

  /** Bu bilgisayar uzun süre bağlanmadı: `sonra` anından beri kaçırdığı mesajları hesabın öteki bilgisayarlarından ister. */
  async gecmisIste(sonra: string) {
    const ben = this.kimlik;
    const cihazlar = await this.anahtarlar.getir(ben.kullanici_id);
    if (!cihazlar.some((c) => c.cihaz_id !== ben.cihaz_id)) return;
    await this.hat.gonder(ben.kullanici_id, this.icerikOlustur(ben.kullanici_id, { tur: 'gecmis_iste', sonra }));
  }

  /**
   * Diğer cihazımın gönderdiği geçmiş paketini indirir, açar ve bu cihazdaki geçmişle birleştirir (olan mesaj yeniden
   * yazılmaz). `tasinan`: paketi gönderen bilgisayar artık kullanılmayacak (taşınma); gönderemediği mesajlar bu
   * bilgisayarın kuyruğuna girer ve içe alma bitince oradaki oturum kapatılır. Önce içe alınır: kapanan bilgisayarın
   * mesajı tanınmaz, yazışması da silinir; sıra ters olsaydı yarıda kalan aktarım geçmişi yok ederdi.
   */
  private async gecmisIceAl(dosya: { dosya_id: string; anahtar: string }, tasinan: number | null) {
    const sifreli = await this.ag.ikiliAl(`/api/dosya/${dosya.dosya_id}`);
    if (!sifreli) throw new Error('Geçmiş paketi sunucuda yok');
    const acik = gunzipSync(paketCoz(sifreli, dosya.anahtar), { maxOutputLength: 1024 * 1024 * 1024 });
    const paket = GecmisPaketSema.parse(JSON.parse(acik.toString('utf8'))) as unknown as GecmisPaketi;
    let sayi = 0;
    let kuyruga = 0;
    // Son yazışılan sohbetin dosyası en son yazılır: sohbetler dosyanın değişme zamanıyla seçilir (bkz. Gecmis.sohbetIdleri).
    // Paketteki sırayla (yeniden eskiye) yazılsaydı en eski sohbet en yeni görünürdü.
    const sirali = paket.sohbetler.map((s) => ({ ...s, zaman: s.kayitlar.reduce((en, k) => (k.yon !== 'bilgi' && k.zaman > en ? k.zaman : en), '') })).sort(zamanSirasi);
    for (const s of sirali)
      for (const k of s.kayitlar) {
        if (!(await this.g.kaydet(s.id, k))) continue;
        sayi++;
        const icerik = k.yon === 'giden' && (k.durum === 'gonderiliyor' || k.durum === 'bekliyor') ? this.kayittanIcerik(s.id, k) : null;
        if (!icerik) continue;
        this.hat.ekle(s.id, icerik);
        kuyruga++;
      }
    if (sayi > 0) await this.b.listeyiYenile();
    if (kuyruga > 0) this.hat.hepsiniDene();
    // Hatırlatıcılar da (taşınmada eski oturum kapanmadan önce) bu bilgisayardakilerle birleştirilir.
    const hatirlatici =
      paket.hatirlaticilar || paket.hatirlatici_silinenler
        ? await this.b.hatirlaticilariBirlestir({ kayitlar: paket.hatirlaticilar, silinenler: paket.hatirlatici_silinenler })
        : 0;
    const alinan = [sayi > 0 && `${sayi} mesaj`, hatirlatici > 0 && `${hatirlatici} hatırlatıcı`].filter(Boolean).join(' ve ');
    if (tasinan !== null) {
      const islenemeyen = await this.g.diskeIsle();
      if (paket.sohbetler.some((s) => islenemeyen.has(s.id))) throw new Error('Alınan geçmiş diske işlenemedi');
      await this.ag.istek(`/api/cihaz/${tasinan}`, 'DELETE');
      this.b.bildirim({
        sohbetId: SOHBETSIZ,
        baslik: 'Hesabınız bu bilgisayara taşındı',
        metin: `Eski bilgisayarınızdaki oturum kapatıldı.${alinan ? ` ${alinan} bu bilgisayara alındı.` : ''}`,
      });
    } else if (alinan)
      this.b.bildirim({ sohbetId: SOHBETSIZ, baslik: 'Mesaj geçmişiniz aktarıldı', metin: `Diğer bilgisayarınızdan ${alinan} bu bilgisayara alındı.` });
  }

  /**
   * Hatırlatıcı değişikliklerini hesabın öteki bilgisayarlarına uçtan uca şifreli gönderir; zarf sınırına sığsın diye
   * parçalara bölünür. Sunucu bir parçayı alınca `hatirlaticiGonderildi` çağrılır. Öteki bilgisayar yoksa gönderilecek
   * kimse yoktur, değişiklik gitmiş sayılır (sonradan eklenen bilgisayar hepsini geçmiş paketiyle alır). Gönderilemeyen
   * (bağlantı yok, program kapandı) değişiklik hatırlatıcı dosyasında bekler, bir sonraki gönderimde yeniden gider.
   */
  async hatirlaticiGonder(d: HatirlaticiDegisimi) {
    const ben = this.kimlik;
    const cihazlar = await this.anahtarlar.getir(ben.kullanici_id);
    if (!cihazlar.some((c) => c.cihaz_id !== ben.cihaz_id)) return this.b.hatirlaticiGonderildi(d);
    for (const parca of hatirlaticiParcalari(d)) {
      const icerik = this.icerikOlustur(ben.kullanici_id, { tur: 'hatirlatici', ...parca });
      this.hatirlaticiOnaylari.set(icerik.mesaj_id, parca);
      void this.hat.gonder(ben.kullanici_id, icerik);
    }
  }

  /* ---------- Gönderme ---------- */

  /** İçeriğin sohbet alanları: kişisel sohbette karşı kişi; grupta grup kimliği (sohbet alanı gönderenin kendisidir). */
  private sohbetAlanlari(sohbetId: number) {
    const ben = this.kimlik.kullanici_id;
    return grupMu(sohbetId)
      ? { gonderen_kullanici_id: ben, sohbet_kullanici_id: ben, grup_id: sohbetGrubu(sohbetId) }
      : { gonderen_kullanici_id: ben, sohbet_kullanici_id: sohbetId };
  }

  private icerikOlustur(sohbetId: number, tur: IcerikTuru): Icerik {
    return { ...tur, mesaj_id: randomUUID(), ...this.sohbetAlanlari(sohbetId), zaman: new Date().toISOString() } as Icerik;
  }

  /** Geçmişteki giden kayıttan yeniden gönderilecek içeriği kurar (dosya anahtarı da geçmişte durur). */
  private kayittanIcerik(sohbetId: number, kayit: DepoKayit): Icerik | null {
    const ortak = { mesaj_id: kayit.mesaj_id, ...this.sohbetAlanlari(sohbetId), zaman: kayit.zaman };
    if (kayit.metin !== undefined) {
      const y = kayit.yanit;
      const yanit = y && {
        mesaj_id: y.mesaj_id,
        ozet: y.ozet,
        gonderen_kullanici_id: y.kimden === 'ben' ? ortak.gonderen_kullanici_id : (y.kimden_id ?? sohbetId),
      };
      return { ...ortak, tur: 'metin', metin: kayit.metin, ...(yanit && { yanit }), ...(kayit.iletildi && { iletildi: true }) };
    }
    if (kayit.dosya && kayit.dosya_gizli)
      return { ...ortak, tur: 'dosya', dosya: { ...kayit.dosya, ...kayit.dosya_gizli }, ...(kayit.iletildi && { iletildi: true }) };
    return null;
  }

  /**
   * Mesaj önce şifreli geçmişe "gönderiliyor" olarak yazılır, sonra gönderilir. Program bu arada
   * kapanırsa bir sonraki açılışta yeniden gönderilir; alıcı aynı mesaj_id'yi ikinci kez kaydetmez.
   */
  private async kaydetVeGonder(sohbetId: number, icerik: Icerik, kayit: DepoKayit) {
    await this.g.kaydet(sohbetId, kayit);
    if (!grupMu(sohbetId)) await this.b.kisiyiTani(sohbetId);
    this.sohbeteEkle(sohbetId, kayit);
    this.b.yay({ t: 'mesaj', kisi_id: sohbetId, kayit });
    await this.hat.gonder(sohbetId, icerik);
  }

  /** Sunucudaki tek kullanımlık ön anahtarlar azaldıysa yenilerini yükler. */
  private async onanahtarTamamla() {
    const { sayi } = await this.ag.istek<{ sayi: number }>('/api/onanahtar/sayi');
    if (sayi >= 25) return;
    const onanahtarlar = await this.b.sirala('ön anahtarlar', () => this.acik.signal.onanahtarEkle(100));
    await this.ag.istek('/api/onanahtar', 'POST', { onanahtarlar });
  }

  private async durumGuncelle(sohbetId: number, mesajId: string, durum: GecmisKayit['durum']) {
    if (await this.g.durum(sohbetId, mesajId, durum)) this.b.yay({ t: 'mesaj_durum', kisi_id: sohbetId, mesaj_id: mesajId, durum });
  }

  private kendisiDegil(sohbetId: number) {
    if (sohbetId === this.b.kimlik.kullanici_id) throw new Error('Kendinize mesaj gönderemezsiniz');
  }

  async mesajGonder(sohbetId: number, metin: string, yanitId?: string) {
    this.kendisiDegil(sohbetId);
    metin = mesajMetni(metin);
    if (!metin) return;
    // Yanıtlanan mesaj bu sohbette olmalı; bulunamazsa mesaj alıntısız gider.
    const hedef = yanitId ? await this.g.bul(sohbetId, yanitId) : undefined;
    // Yanıtlanan mesajı yazan: ben, kişisel sohbette karşı kişi, grupta mesajı yazan üye.
    const yazan = hedef?.yon === 'giden' ? this.kimlik.kullanici_id : grupMu(sohbetId) ? hedef?.gonderen : sohbetId;
    const yanit: YanitBilgisi | undefined =
      hedef && hedef.yon !== 'bilgi' && !hedef.silindi && yazan ? { mesaj_id: hedef.mesaj_id, ozet: ozet(hedef), gonderen_kullanici_id: yazan } : undefined;
    const i = this.icerikOlustur(sohbetId, { tur: 'metin', metin, ...(yanit && { yanit }) });
    const alinti = yanit && hedef && { yanit: this.alinti(hedef, grupMu(sohbetId)) };
    await this.kaydetVeGonder(sohbetId, i, { mesaj_id: i.mesaj_id, yon: 'giden', zaman: i.zaman, durum: 'gonderiliyor', metin, ...alinti });
  }

  /** Mesaja ifade bırakır (boş ifade kaldırır); karşı tarafa ve kendi diğer cihazlarıma gider. */
  async ifadeBirak(sohbetId: number, mesajId: string, ifade: string) {
    this.kendisiDegil(sohbetId);
    const i = this.icerikOlustur(sohbetId, { tur: 'ifade', hedef_mesaj_id: mesajId, ifade });
    const ifadeler = await this.g.ifade(sohbetId, mesajId, 'ben', ifade, i.zaman);
    if (!ifadeler) return;
    this.b.yay({ t: 'mesaj_ifade', kisi_id: sohbetId, mesaj_id: mesajId, ifadeler });
    void this.hat.gonder(sohbetId, i);
    await this.ozetiTazele(sohbetId);
  }

  /** Kendi metin mesajımı düzenler; karşı tarafa ve kendi diğer cihazlarıma gider. */
  async mesajDuzenle(sohbetId: number, mesajId: string, metin: string) {
    this.kendisiDegil(sohbetId);
    metin = mesajMetni(metin);
    if (!metin) throw new Error('Mesaj boş olamaz');
    const m = await this.g.bul(sohbetId, mesajId);
    if (!m || m.yon !== 'giden' || m.metin === undefined) throw new Error('Bu mesaj düzenlenemez');
    if (Date.now() - Date.parse(m.zaman) > DUZENLEME_SURESI_MS) throw new Error('Mesajlar gönderildikten sonra 15 dakika içinde düzenlenebilir');
    // Sunucuya ulaşmış mesajın düzenlemesi bağlantı yokken beklemeye alınmaz: alıcı, süresi geçtikten sonra ulaşan
    // düzenlemeyi uygulamaz; iki tarafta farklı metin kalırdı. Henüz gönderilmemiş mesaj düzenlenir, ikisi birlikte gider.
    if ((m.duzenleme ?? 0) >= DUZENLEME_UST) throw new Error('Bu mesaj daha fazla düzenlenemez');
    if (!ulasmadi(m.durum) && (this.kapali || !this.b.ag.bagli)) throw new Error('Düzenlemek için sunucuya bağlı olmalısınız');
    const i = this.icerikOlustur(sohbetId, { tur: 'duzenle', hedef_mesaj_id: mesajId, metin });
    if (await this.duzenlemeyiUygula(sohbetId, mesajId, 'giden', metin, i.zaman)) void this.hat.gonder(sohbetId, i);
  }

  /** Mesajı yalnızca bu bilgisayardan siler; henüz gönderilmemiş kendi mesajımsa gönderilmez de. */
  async mesajSil(sohbetId: number, mesajId: string) {
    this.hat.iptal(mesajId);
    if (await this.g.mesajSil(sohbetId, mesajId)) await this.silmeyiDuyur(sohbetId, mesajId, false);
  }

  /**
   * Kendi mesajımı herkesten siler: silme alıcılara ve kendi diğer bilgisayarlarıma gider, dosyanın sunucudaki şifreli
   * kopyası hemen silinir. Alıcının okuduğu metin ya da kaydettiği dosya geri alınamaz.
   */
  async herkestenSil(sohbetId: number, mesajId: string) {
    this.kendisiDegil(sohbetId);
    const m = await this.g.bul(sohbetId, mesajId);
    if (!m || m.yon !== 'giden' || m.silindi) throw new Error('Bu mesaj herkesten silinemez');
    if (Date.now() - Date.parse(m.zaman) > SILME_SURESI_MS) throw new Error('Mesajlar gönderildikten sonra 24 saat içinde herkesten silinebilir');
    // Silme bağlantı yokken beklemeye alınmaz: program o arada kapanırsa alıcılardaki mesaj kalırdı.
    if (this.kapali || !this.b.ag.bagli) throw new Error('Herkesten silmek için sunucuya bağlı olmalısınız');
    // Dosya 30 gün dolup zaten silinmişse sorun yok.
    if (m.dosya)
      await this.ag.istek(`/api/dosya/${m.dosya.dosya_id}`, 'DELETE').catch((e) => {
        if (!(e instanceof AgHatasi && e.kod === 404)) throw e;
      });
    this.hat.iptal(mesajId);
    const i = this.icerikOlustur(sohbetId, { tur: 'sil', hedef_mesaj_id: mesajId });
    if (await this.g.herkestenSil(sohbetId, mesajId, 'giden')) await this.silmeyiDuyur(sohbetId, mesajId, true);
    await this.hat.gonder(sohbetId, i);
  }

  /**
   * Mesajı başka sohbetlere iletir; alıcıda "İletildi" yazar. Dosya yeniden yüklenmez: sunucudaki şifreli kopyası her
   * sohbet için çoğaltılır (asıl silinse de iletilen kalır), anahtarı yine uçtan uca şifreli mesajla gider.
   */
  async mesajIlet(sohbetId: number, mesajId: string, hedefler: number[]) {
    const m = await this.g.bul(sohbetId, mesajId);
    const gizli = m?.dosya_gizli;
    if (!m || m.yon === 'bilgi' || m.silindi || (m.metin === undefined && !(m.dosya && gizli))) throw new Error('Bu mesaj iletilemez');
    const liste = [...new Set(hedefler)];
    if (liste.length === 0 || liste.length > ILETME_UST) throw new Error(`Bir mesaj en çok ${ILETME_UST} sohbete iletilebilir`);
    for (const h of liste) this.kendisiDegil(h);
    if (m.dosya && (this.kapali || !this.b.ag.bagli)) throw new Error('Dosya iletmek için sunucuya bağlı olmalısınız');
    for (const h of liste) {
      if (m.dosya && gizli) {
        const { dosya_id } = await this.ag.istek<{ dosya_id: string }>(`/api/dosya/${m.dosya.dosya_id}/kopya`, 'POST').catch((e) => {
          throw e instanceof AgHatasi && e.kod === 404 ? new Error('Dosya sunucuda artık yok (30 gün dolmuş ya da gönderen silmiş); iletilemez') : e;
        });
        const dosya: DosyaBilgisi = { ...m.dosya, dosya_id, ...gizli };
        const i = this.icerikOlustur(h, { tur: 'dosya', dosya, iletildi: true });
        await this.kaydetVeGonder(h, i, { mesaj_id: i.mesaj_id, yon: 'giden', zaman: i.zaman, durum: 'gonderiliyor', iletildi: true, ...dosyaAlanlari(dosya) });
      } else {
        const i = this.icerikOlustur(h, { tur: 'metin', metin: m.metin!, iletildi: true });
        await this.kaydetVeGonder(h, i, { mesaj_id: i.mesaj_id, yon: 'giden', zaman: i.zaman, durum: 'gonderiliyor', metin: m.metin!, iletildi: true });
      }
    }
  }

  async yenidenGonder(sohbetId: number, mesajId: string) {
    const kayit = await this.g.bul(sohbetId, mesajId);
    const icerik = kayit && kayit.yon === 'giden' && kayit.durum === 'hata' ? this.kayittanIcerik(sohbetId, kayit) : null;
    if (!icerik) return;
    await this.durumGuncelle(sohbetId, mesajId, 'gonderiliyor');
    await this.hat.gonder(sohbetId, icerik);
  }

  /**
   * Dosyayı şifreler, yükler ve mesajını gönderir. `ad`: gösterilecek ad (yoksa dosyanın kendi adı); `onizleme`:
   * fotoğrafın küçük önizlemesi (biçimi ya da boyutu uymuyorsa mesaja konmaz, dosya yine gider); `sinyal`
   * durdurulursa yükleme kesilir ve mesaj gönderilmez; `ilerleme` yüklenen yüzdeyi alır.
   */
  async dosyaGonder(
    sohbetId: number,
    yol: string,
    s: { ad?: string | undefined; onizleme?: string | undefined; sinyal?: AbortSignal | undefined; ilerleme?: ((yuzde: number) => void) | undefined } = {},
  ) {
    this.kendisiDegil(sohbetId);
    const bilgi = await stat(yol);
    if (!bilgi.isFile()) throw new Error('Klasör gönderilemez; dosya seçin');
    if (bilgi.size > DOSYA_UST_SINIR) throw new Error(`Dosya ${DOSYA_UST_SINIR / MB} MB sınırını aşıyor`);
    if (this.kapali || !this.b.ag.bagli) throw new Error('Dosya göndermek için sunucuya bağlı olmalısınız');
    const onizleme = s.onizleme && s.onizleme.length <= ONIZLEME_UST && ONIZLEME_BICIM.test(s.onizleme) ? s.onizleme : undefined;
    await geciciDosyayla(async (gecici) => {
      const sifreli = await dosyaSifrele(yol, gecici);
      s.sinyal?.throwIfAborted();
      const dosya_id = await this.ag.yukle(gecici, { sinyal: s.sinyal, ilerleme: s.ilerleme });
      const dosya: DosyaBilgisi = {
        dosya_id,
        ad: gorunmezleriAt(s.ad ?? basename(yol)) || 'dosya',
        boyut: sifreli.boyut,
        anahtar: sifreli.anahtar,
        sha256: sifreli.sha256,
        ...(onizleme && { onizleme }),
      };
      const i = this.icerikOlustur(sohbetId, { tur: 'dosya', dosya });
      await this.kaydetVeGonder(sohbetId, i, { mesaj_id: i.mesaj_id, yon: 'giden', zaman: i.zaman, durum: 'gonderiliyor', ...dosyaAlanlari(dosya) });
    });
  }

  /** Sohbet başına gönderilmeyi bekleyen ve yüklenen dosyalar (yalnızca bellekte). */
  private readonly yuklemeler = new Map<number, YuklemeIsi[]>();
  /** Dosyalar birer birer yüklenir: sıra tektir, bant genişliği bölünmez, mesajlar eklendikleri sırayla gider. */
  private yuklemeSirasi: Promise<void> = Promise.resolve();

  /** Sohbette gönderilmeyi bekleyen ve yüklenen dosyalar; pencere ilerlemeyi ve iptal düğmesini bundan çizer. */
  yuklemeListesi(sohbetId: number): Yukleme[] {
    return (this.yuklemeler.get(sohbetId) ?? []).map(({ id, ad, boyut, yuzde, durum, hata }) => ({ id, ad, boyut, yuzde, durum, ...(hata && { hata }) }));
  }

  private yuklemeleriYay(sohbetId: number) {
    this.b.yay({ t: 'yuklemeler', kisi_id: sohbetId, liste: this.yuklemeListesi(sohbetId) });
  }

  /** İşin geçici dosyasını (yapıştırılan içerik) siler; bir kez çalışır. */
  private yuklemeTemizle(is: YuklemeIsi) {
    const temizle = is.temizle;
    is.temizle = undefined;
    void temizle?.().catch(yutVeKaydet('geçici dosya temizliği'));
  }

  private yuklemeCikar(sohbetId: number, is: YuklemeIsi) {
    const kalan = (this.yuklemeler.get(sohbetId) ?? []).filter((x) => x !== is);
    if (kalan.length) this.yuklemeler.set(sohbetId, kalan);
    else this.yuklemeler.delete(sohbetId);
    this.yuklemeleriYay(sohbetId);
    this.yuklemeTemizle(is);
  }

  /**
   * Eklenen dosyaları sırayla gönderir, ardından (varsa) açıklama yazısını mesaj olarak gönderir. Açıklama ayrı mesajdır:
   * dosya mesajına eklenen bir alanı eski sürümler göstermezdi. Sıra burada tutulur, pencerede değil: pencere kapansa da
   * kuyruktaki dosyalar ve açıklama gider. Hata veren dosya, kullanıcı kaldırana dek listede "hata" olarak kalır.
   * Hiçbir dosya gitmediyse (hepsi iptal edildi ya da hata verdi) açıklama da gönderilmez.
   */
  topluGonder(sohbetId: number, dosyalar: GonderilecekDosya[], metin?: string, yanitId?: string): Promise<void> {
    this.kendisiDegil(sohbetId);
    const isler = dosyalar.map((d): YuklemeIsi => ({ ...d, yuzde: 0, durum: 'sirada', iptal: new AbortController() }));
    this.yuklemeler.set(sohbetId, [...(this.yuklemeler.get(sohbetId) ?? []), ...isler]);
    this.yuklemeleriYay(sohbetId);
    return (this.yuklemeSirasi = this.yuklemeSirasi.then(async () => {
      let giden = 0;
      for (const is of isler) if (await this.yukle(sohbetId, is)) giden++;
      if (metin && giden > 0) await this.mesajGonder(sohbetId, metin, yanitId).catch(yutVeKaydet('açıklama gönderimi'));
    }));
  }

  /** Sıradaki tek dosyayı gönderir; gittiyse true. İptal edilen listeden çıkar, hata veren listede kalır. */
  private async yukle(sohbetId: number, is: YuklemeIsi): Promise<boolean> {
    // Sırası gelmeden iptal edilen iş listeden zaten çıkarılmıştır.
    if (is.iptal.signal.aborted) return false;
    is.durum = 'yukleniyor';
    this.yuklemeleriYay(sohbetId);
    try {
      await this.dosyaGonder(sohbetId, is.yol, {
        ad: is.ad,
        onizleme: is.onizleme,
        sinyal: is.iptal.signal,
        // Her parçada değil, yüzde en az iki puan ilerleyince duyurulur.
        ilerleme: (yuzde) => {
          if (yuzde - is.yuzde < 2 && yuzde < 100) return;
          is.yuzde = yuzde;
          this.yuklemeleriYay(sohbetId);
        },
      });
      this.yuklemeCikar(sohbetId, is);
      return true;
    } catch (e) {
      if (is.iptal.signal.aborted) this.yuklemeCikar(sohbetId, is);
      else {
        is.durum = 'hata';
        is.hata = e instanceof Error ? e.message : String(e);
        this.yuklemeleriYay(sohbetId);
        // Yeniden deneme yoktur: yapıştırılan içeriğin geçici kopyası, kullanıcı satırı kaldırmasını beklemeden silinir.
        this.yuklemeTemizle(is);
      }
      return false;
    }
  }

  /** Sıradaki dosyayı kuyruktan çıkarır, yüklenmekte olanı durdurur, hata vereni listeden kaldırır. */
  yuklemeIptal(sohbetId: number, yuklemeId: string) {
    const is = this.yuklemeler.get(sohbetId)?.find((x) => x.id === yuklemeId);
    if (!is) return;
    is.iptal.abort();
    // Yüklenmekte olan, isteği kesilince `yukle` içinde listeden çıkar.
    if (is.durum !== 'yukleniyor') this.yuklemeCikar(sohbetId, is);
  }

  /**
   * Fotoğrafı Köprü'nün fotoğraf penceresinde göstermek için indirip belleğe çözer; çözülmüş içerik diske yazılmaz.
   * Yalnızca bilinen fotoğraf türleri ve GORUNTU_UST'e kadar: resmi çözen, korumalı pencere sürecidir (ana süreç
   * baytlara bakmaz). Daha büyüğü Windows'ta açılır ya da kaydedilir.
   */
  async fotografOku(sohbetId: number, mesajId: string): Promise<{ veri: Uint8Array; tur: string }> {
    const kayit = await this.g.bul(sohbetId, mesajId);
    const a = kayit?.dosya && kayit.dosya_gizli;
    if (!kayit?.dosya || !a) throw new Error('Dosya anahtarı bulunamadı');
    const tur = goruntuTuru(kayit.dosya.ad);
    if (!tur) throw new Error('Bu dosya fotoğraf değil; kaydedip açın');
    if (kayit.dosya.boyut > GORUNTU_UST) throw new Error(`Fotoğraf ${GORUNTU_UST / MB} MB'tan büyük; Windows’ta açın ya da kaydedin`);
    const dosyaId = kayit.dosya.dosya_id;
    return geciciDosyayla(async (gecici) => {
      await this.ag.indir(dosyaId, gecici);
      try {
        return { veri: new Uint8Array(await dosyaCozBellege(gecici, a.anahtar, a.sha256)), tur };
      } catch (e) {
        throw e instanceof ZarfHatasi ? new Error('Dosya doğrulanamadı; bozulmuş olabilir') : e;
      }
    });
  }

  /**
   * Fotoğrafı Windows'un görüntüleyicisinde açmak için indirip `dizin` altına, asıl adıyla çözer; yolunu döndürür.
   * Yalnızca bilinen fotoğraf türleri: görüntüleyiciyi dosya adının uzantısı seçer, başka tür bu yolla açılmaz.
   * Çözülmüş kopya şifreli geçmişin dışındadır; silinmesi çağıranın işidir (bkz. index.ts → acilanlariSil). Kopya
   * duruyorsa yeniden indirilmez.
   */
  async fotografCoz(sohbetId: number, mesajId: string, dizin: string): Promise<string> {
    const kayit = await this.g.bul(sohbetId, mesajId);
    if (!kayit?.dosya) throw new Error('Dosya bulunamadı');
    const ad = guvenliDosyaAdi(kayit.dosya.ad);
    if (!goruntuTuru(ad)) throw new Error('Bu dosya fotoğraf değil; kaydedip açın');
    // Klasör adı mesajın kimliğidir; yola yalnızca beklenen biçimdeyse girer.
    if (!/^[0-9a-f-]{36}$/i.test(kayit.mesaj_id)) throw new Error('Dosya bulunamadı');
    const hedef = join(dizin, kayit.mesaj_id, ad);
    if (await stat(hedef).then((s) => s.isFile(), () => false)) return hedef;
    await mkdir(dirname(hedef), { recursive: true });
    await this.dosyaKaydet(sohbetId, mesajId, hedef);
    return hedef;
  }

  /** Kaydet penceresinde önerilecek dosya adı; mesaj dosya değilse hata. */
  async dosyaAdi(sohbetId: number, mesajId: string): Promise<string> {
    const kayit = await this.g.bul(sohbetId, mesajId);
    if (!kayit?.dosya) throw new Error('Dosya bulunamadı');
    return guvenliDosyaAdi(kayit.dosya.ad);
  }

  async dosyaKaydet(sohbetId: number, mesajId: string, hedef: string) {
    const kayit = await this.g.bul(sohbetId, mesajId);
    const a = kayit?.dosya && kayit.dosya_gizli;
    if (!kayit?.dosya || !a) throw new Error('Dosya anahtarı bulunamadı');
    const dosyaId = kayit.dosya.dosya_id;
    await geciciDosyayla(async (gecici) => {
      // İndirme hedefe dokunmaz: başarısız olursa kullanıcının üzerine yazmayı seçtiği dosya yerinde kalır.
      await this.ag.indir(dosyaId, gecici);
      try {
        await dosyaCoz(gecici, hedef, a.anahtar, a.sha256);
      } catch (e) {
        await rm(hedef, { force: true });
        throw e instanceof ZarfHatasi ? new Error('Dosya doğrulanamadı; bozulmuş olabilir') : e;
      }
    });
  }

  async okundu(sohbetId: number) {
    this.kisiler.okundu(sohbetId);
    this.b.kisileriYay();
    const ids = await this.g.okunmamislar(sohbetId);
    if (ids.length === 0) return;
    // Grupta okundu bilgisi her mesajı yazana ayrı gider.
    const yazanlar = new Map<number, string[]>();
    if (grupMu(sohbetId))
      for (const id of ids) {
        const yazan = (await this.g.bul(sohbetId, id))?.gonderen;
        if (yazan) yazanlar.set(yazan, [...(yazanlar.get(yazan) ?? []), id]);
      }
    for (const id of ids) await this.g.durum(sohbetId, id, 'okundu');
    // Bir bildirim en çok TOPLU_UST kimlik taşır; fazlası atılmaz, ayrı bildirimlerle gider.
    const parcalar = (l: string[]) => Array.from({ length: Math.ceil(l.length / TOPLU_UST) }, (_, i) => l.slice(i * TOPLU_UST, (i + 1) * TOPLU_UST));
    for (const [yazan, l] of yazanlar)
      for (const p of parcalar(l)) void this.hat.gonder(yazan, this.icerikOlustur(yazan, { tur: 'okundu', mesaj_idler: p, grup: sohbetGrubu(sohbetId) }));
    if (grupMu(sohbetId)) return;
    for (const p of parcalar(ids)) void this.hat.gonder(sohbetId, this.icerikOlustur(sohbetId, { tur: 'okundu', mesaj_idler: p }));
  }

  /** Sohbeti bu bilgisayardan siler; gönderilmeyi bekleyen mesajları da iptal edilir. */
  async sohbetSil(sohbetId: number) {
    this.hat.sohbetIptal(sohbetId);
    await this.g.sil(sohbetId);
    this.kisiler.sohbetSil(sohbetId);
    this.b.kisileriYay();
  }

  gecmis(sohbetId: number) {
    return this.g.liste(sohbetId);
  }

  async guvenlikNumarasi(kisiId: number) {
    const kimlik = this.kimlik;
    const ben = await this.anahtarlar.getir(kimlik.kullanici_id);
    const o = await this.anahtarlar.getir(kisiId);
    return guvenlikNumarasi(
      { id: kimlik.kullanici_id, ed: ben.map((c) => c.kimlik_pub) },
      { id: kisiId, ed: o.map((c) => c.kimlik_pub) },
    );
  }
}

const MB = 1024 * 1024;
const MESAJ_UST = 10_000;

/** Gönderilecek metni kırpar; sınırı aşarsa hata. Boş metne ne yapılacağı çağırana kalır. */
function mesajMetni(metin: string): string {
  metin = metin.trim();
  if (metin.length > MESAJ_UST) throw new Error('Mesaj çok uzun');
  return metin;
}

/** Şifreli dosya için geçici yol verir; iş bitince (hata olsa da) dosyayı siler. */
async function geciciDosyayla<T>(f: (yol: string) => Promise<T>): Promise<T> {
  const gecici = join(tmpdir(), `sydv-${randomUUID()}.enc`);
  try {
    return await f(gecici);
  } finally {
    await rm(gecici, { force: true });
  }
}

/**
 * Karşı taraftan gelen dosya adını Windows'ta güvenle önerilebilir hale getirir: klasör kısmı
 * (..\, C:\) atılır, geçersiz karakterler kaldırılır, sondaki nokta/boşluk silinir.
 */
export function guvenliDosyaAdi(ad: string): string {
  const temiz = win32
    .basename(gorunmezleriAt(ad).replaceAll('/', '\\'))
    .replace(/[<>:"|?*]/g, '_')
    .replace(/[. ]+$/, '')
    .slice(0, 200);
  return !temiz || /^(con|prn|aux|nul|com\d|lpt\d)(\..*)?$/i.test(temiz) ? `dosya_${temiz}` : temiz;
}

/**
 * Kullanıcının diske kaydettiği dosyaya Windows'un "internetten geldi" işaretini koyar (tarayıcıların indirdiklerine
 * koyduğu Zone.Identifier akışı): Windows ve Office işaretli dosyayı açarken uyarır, çalıştırılabilir dosyayı SmartScreen'den
 * geçirir, makroları kapalı tutar. İşaret NTFS'e özgüdür; yazılamazsa (USB bellek, ağ diski) dosya yine kaydedilmiştir.
 */
export async function internettenGeldi(yol: string): Promise<void> {
  if (process.platform !== 'win32') return;
  await writeFile(`${yol}:Zone.Identifier`, '[ZoneTransfer]\r\nZoneId=3\r\n').catch(yutVeKaydet('dosya işareti'));
}

/** Alıntıda ve bildirimde gösterilen kısa mesaj özeti. */
function ozet(m: GecmisKayit): string {
  return (m.dosya ? `📎 ${m.dosya.ad}` : (m.metin ?? '')).slice(0, YANIT_OZET_UST);
}

/** Dosyanın anahtarı ve özeti yalnızca ana süreçteki şifreli geçmişte durur, pencereye gitmez. */
function dosyaAlanlari(d: DosyaBilgisi): Pick<DepoKayit, 'dosya' | 'dosya_gizli'> {
  return {
    dosya: { dosya_id: d.dosya_id, ad: d.ad, boyut: d.boyut, ...(d.onizleme && { onizleme: d.onizleme }) },
    dosya_gizli: { anahtar: d.anahtar, sha256: d.sha256 },
  };
}
