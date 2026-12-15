import { grupMu, sohbetGrubu, type CihazAnahtari, type CihazPaketi, type Icerik, type IstemciMesaj, type SunucuHataKodu } from '@sydv/shared';
import type { GecmisKayit } from '../ortak';
import { yutVeKaydet } from './gunluk';
import type { SignalDepo } from './signal';

/** Mesaj hattının dış dünyası. Cekirdek gerçek ağ/Signal/geçmişi verir; testler sahtelerini. */
export interface HatBaglami {
  /** Oturum yoksa null. */
  ben(): { kullanici_id: number; cihaz_id: number } | null;
  bagli(): boolean;
  signal(): Pick<SignalDepo, 'oturumVar' | 'oturumKur' | 'sifrele' | 'tekYazmayla'> | null;
  /** Bilinen cihaz anahtarları; hiç getirilmediyse undefined. Grup sohbetinde (eksi kimlik) diğer üyelerin cihazları. */
  anahtarlar(kullaniciId: number): CihazAnahtari[] | undefined;
  anahtarGetir(kullaniciId: number): Promise<unknown>;
  paketAl(kullaniciId: number, cihazlar: number[]): Promise<CihazPaketi[]>;
  gonder(m: IstemciMesaj): void;
  /** Signal durumuna dokunan işler bu kuyrukta sırayla çalışır. */
  sirala<T>(f: () => Promise<T>): Promise<T>;
  /** Geçmişteki mesajın durumunu değiştirir (yalnızca geçmişe yazılan içerikler için çağrılır). */
  durumGuncelle(sohbetId: number, mesajId: string, durum: GecmisKayit['durum']): Promise<void>;
  /** Teslim bilgilerini toplamak için zamanlayıcı (testte elle tetiklenir). */
  zamanla(f: () => void, ms: number): unknown;
}

interface Bekleyen {
  /** Sohbet kimliği: kişi, ya da grup sohbetinde grubun kimliğinin eksilisi. */
  sohbetId: number;
  icerik: Icerik;
  deneme: number;
}

/** Cihaz listesi değiştiği için reddedilen bir mesaj toplamda en çok bu kadar kez gönderilir. */
export const CIHAZ_DENEME = 2;
/** Bir teslim/okundu bildirimindeki en çok mesaj kimliği (paylaşılan şemadaki sınır). */
export { TOPLU_UST } from '@sydv/shared';
import { GRUP_KOPYA_UST, TOPLU_UST } from '@sydv/shared';

/** Geçici bir nedenle (anahtar ya da paket alınamadı) gönderilemeyenler bağlantı açıkken bu aralıkla yeniden denenir. */
export const YENIDEN_DENEME_MS = 30_000;

/** Geçmişe yazılan (metin / dosya) içerikler; okundu / teslim bildirimleri yazılmaz. */
export const kayitli = (i: Icerik) => i.tur === 'metin' || i.tur === 'dosya';

/**
 * Giden mesaj kuyruğu (outbox). Her içerik sunucu "gonderildi" diyene kadar burada bekler:
 * bağlantı, anahtar ya da oturum yoksa sessizce bekler ve bağlanınca yeniden denenir.
 * Kalıcılık (önce geçmişe yazmak) çağıranın işidir; açılışta gönderilmeyenler `ekle` ile geri yüklenir.
 */
export class MesajHatti {
  private bekleyen = new Map<string, Bekleyen>();
  /** Gönderilmeyi bekleyen teslim bilgileri: kişi (ve grup mesajıysa grup) başına mesaj kimlikleri. */
  private teslimler = new Map<string, { kisiId: number; grup: number | undefined; ids: string[] }>();
  private teslimZamani = false;
  private yenidenZamani = false;

  constructor(private readonly b: HatBaglami) {}

  /** Kuyruğa ekler; göndermeyi denemez. */
  ekle(sohbetId: number, icerik: Icerik) {
    this.bekleyen.set(icerik.mesaj_id, { sohbetId, icerik, deneme: 0 });
  }

  /** Kuyruğa ekleyip hemen göndermeyi dener. */
  gonder(sohbetId: number, icerik: Icerik): Promise<void> {
    this.ekle(sohbetId, icerik);
    return this.dene(icerik.mesaj_id);
  }

  /** Bağlantı kurulunca: bekleyen her şey yeniden denenir. */
  hepsiniDene() {
    for (const id of this.bekleyen.keys()) void this.dene(id);
  }

  bekliyorMu(mesajId: string) {
    return this.bekleyen.has(mesajId);
  }

  /** Sunucu zarfı aldı. */
  async gonderildi(mesajId: string) {
    const b = this.bekleyen.get(mesajId);
    this.bekleyen.delete(mesajId);
    if (b && kayitli(b.icerik)) await this.b.durumGuncelle(b.sohbetId, mesajId, 'gonderildi');
  }

  /** Sunucu zarfı reddetti. Cihaz listesi değiştiyse anahtarlar yenilenip yeniden denenir. */
  async reddedildi(mesajId: string, kod?: SunucuHataKodu) {
    const b = this.bekleyen.get(mesajId);
    if (!b) return;
    const ben = this.b.ben();
    if (kod === 'cihaz_eski' && b.deneme < CIHAZ_DENEME && ben) {
      await this.b.anahtarGetir(b.sohbetId);
      await this.b.anahtarGetir(ben.kullanici_id);
      // Bu çağrı sunucu mesajları kuyruğunun içinden gelir; beklemeden eklenir (yoksa kilitlenir).
      void this.dene(mesajId);
      return;
    }
    if (kod === 'yavas') return this.sonraDene();
    await this.birak(mesajId, b);
  }

  /** Bu sohbete artık gönderilemiyor (ör. gruptan çıkarıldım): bekleyenler hata olarak işaretlenir. */
  async sohbetReddet(sohbetId: number) {
    for (const [id, b] of this.bekleyen) if (b.sohbetId === sohbetId) await this.birak(id, b);
  }

  /** Mesaj kuyruktan çıkar; geçmişteyse "gönderilemedi" olur (kullanıcı yeniden deneyebilir). */
  private async birak(mesajId: string, b: Bekleyen) {
    this.bekleyen.delete(mesajId);
    if (kayitli(b.icerik)) await this.b.durumGuncelle(b.sohbetId, mesajId, 'hata');
  }

  /** Geçici engel: bağlantı kopmasa da bir süre sonra bekleyen her şey yeniden denenir. */
  private sonraDene() {
    if (this.yenidenZamani) return;
    this.yenidenZamani = true;
    this.b.zamanla(() => {
      this.yenidenZamani = false;
      this.hepsiniDene();
    }, YENIDEN_DENEME_MS);
  }

  /** Mesaj silindi: henüz gönderilmediyse gönderilmez (sunucuya ulaşmışsa geri alınmaz). */
  iptal(mesajId: string) {
    this.bekleyen.delete(mesajId);
  }

  /** Sohbet silinince o kişiye bekleyen her şey iptal edilir. */
  sohbetIptal(sohbetId: number) {
    for (const [id, b] of this.bekleyen) if (b.sohbetId === sohbetId) this.bekleyen.delete(id);
    for (const [a, t] of this.teslimler) if (t.kisiId === sohbetId) this.teslimler.delete(a);
  }

  temizle() {
    this.bekleyen.clear();
    this.teslimler.clear();
  }

  /**
   * Alınan mesajın teslim bilgisi; kısa aralıkla toplanıp kişi başına tek bildirimle gönderilir
   * (çevrimdışıyken biriken çok sayıda mesaj için).
   */
  teslimEt(kisiId: number, mesajId: string, icerikOlustur: (kisiId: number, ids: string[], grup?: number) => Icerik, grup?: number) {
    const anahtar = `${kisiId}:${grup ?? ''}`;
    const t = this.teslimler.get(anahtar) ?? { kisiId, grup, ids: [] };
    t.ids.push(mesajId);
    this.teslimler.set(anahtar, t);
    if (this.teslimZamani) return;
    this.teslimZamani = true;
    this.b.zamanla(() => {
      this.teslimZamani = false;
      for (const t of this.teslimler.values())
        for (let i = 0; i < t.ids.length; i += TOPLU_UST) void this.gonder(t.kisiId, icerikOlustur(t.kisiId, t.ids.slice(i, i + TOPLU_UST), t.grup));
      this.teslimler.clear();
    }, 500);
  }

  /**
   * Bağlantı yoksa sessizce bekler (bağlanınca denenir); anahtar ya da oturum o an alınamadıysa bir süre sonra yeniden
   * denenir. Alıcının hiç cihazı yoksa ya da alıcı kendi hesabımsa mesaj beklemez, "gönderilemedi" olur.
   */
  dene(mesajId: string): Promise<void> {
    return this.b.sirala(async () => {
      const b = this.bekleyen.get(mesajId);
      const ben = this.b.ben();
      const signal = this.b.signal();
      if (!b || !ben || !signal || !this.b.bagli()) return;
      // Boş liste de yeniden sorulur: cihazı olmayan kişi bu arada giriş yapmış olabilir.
      if (!this.b.anahtarlar(b.sohbetId)?.length) await this.b.anahtarGetir(b.sohbetId).catch(yutVeKaydet('alıcı anahtarları'));
      if (!this.b.anahtarlar(ben.kullanici_id)) await this.b.anahtarGetir(ben.kullanici_id).catch(yutVeKaydet('kendi anahtarlarım'));
      // Anahtarlar alınırken sohbet reddedilmiş olabilir (kişi yok, gruptan çıkarıldım).
      if (!this.bekleyen.has(mesajId)) return;
      // Alıcının bütün cihazları ve gönderenin diğer cihazları.
      const alici = this.b.anahtarlar(b.sohbetId);
      const digerCihazlarim = (this.b.anahtarlar(ben.kullanici_id) ?? []).filter((c) => c.cihaz_id !== ben.cihaz_id);
      const i = b.icerik;
      // Geçmiş aktarımı yalnızca kendi hedef cihazıma gider.
      const kendime = i.tur === 'gecmis';
      if (!kendime && !alici) return this.sonraDene();
      // Alıcının (grupta diğer üyelerin) hiç cihazı yok ya da alıcı kendi hesabım: mesajı okuyabilecek başka kimse yok,
      // beklemenin anlamı da. Kendi hesabıma adresli içerik aşağıdaki "yalnızca kendi cihazlarıma gidecekse gönderilmez"
      // kuralına takılır; bırakılmazsa sonsuza dek yeniden denenir.
      if (!kendime && !alici!.some((c) => c.kullanici_id !== ben.kullanici_id)) return this.birak(mesajId, b);
      // Teslim bilgisi ve "çözülemedi" yalnızca karşı tarafı ilgilendirir: kendi diğer cihazlarım bu kopyayı okumadan atar.
      const yalnizAliciya = i.tur === 'teslim' || i.tur === 'cozulemedi';
      const hedefler = kendime
        ? digerCihazlarim.filter((c) => c.cihaz_id === i.hedef_cihaz_id)
        : yalnizAliciya
          ? alici!
          : [...alici!, ...digerCihazlarim];
      if (hedefler.length === 0) return this.sonraDene();

      const metin = new TextEncoder().encode(JSON.stringify(b.icerik));
      const kopyalar: { cihaz_id: number; govde: string }[] = [];
      // Signal durumu cihaz başına değil, bütün kopyalar şifrelendikten sonra bir kez diske yazılır (gönderimden önce).
      await signal.tekYazmayla(async () => {
        // Oturumu olmayan cihazlar için anahtar paketi alınıp oturum kurulur.
        for (const kul of new Set(hedefler.map((c) => c.kullanici_id))) {
          const eksik = hedefler.filter((c) => c.kullanici_id === kul && !signal.oturumVar(kul, c.cihaz_id));
          if (eksik.length === 0) continue;
          // Bir üyenin paketi alınamazsa (ör. sınır aşıldı) diğerlerine yine gönderilir.
          const paketler =
            (await this.b
              .paketAl(
                kul,
                eksik.map((c) => c.cihaz_id),
              )
              .catch(yutVeKaydet('anahtar paketi'))) ?? [];
          for (const p of paketler) await signal.oturumKur(kul, p, ben.kullanici_id, ben.cihaz_id).catch(yutVeKaydet('Signal oturumu kurma'));
        }
        const hazir = hedefler.filter((c) => signal.oturumVar(c.kullanici_id, c.cihaz_id));
        // Yalnızca kendi cihazlarıma gidecekse gönderilmez: sunucu "gönderildi" der ama alıcıya hiçbir şey ulaşmaz.
        if (!kendime && !hazir.some((c) => c.kullanici_id !== ben.kullanici_id)) return;
        for (const c of hazir) {
          const z = await signal.sifrele(metin, c.kullanici_id, c.cihaz_id, ben.kullanici_id, ben.cihaz_id);
          kopyalar.push({ cihaz_id: c.cihaz_id, govde: JSON.stringify(z) });
        }
      });
      if (kopyalar.length === 0) return this.sonraDene();
      b.deneme++;
      this.b.gonder(
        grupMu(b.sohbetId)
          ? { t: 'grup_gonder', mesaj_id: mesajId, grup_id: sohbetGrubu(b.sohbetId), kopyalar: kopyalar.slice(0, GRUP_KOPYA_UST) }
          : { t: 'zarf_gonder', mesaj_id: mesajId, alici_kullanici_id: b.sohbetId, kopyalar },
      );
    });
  }
}
