import { grupMu, sohbetGrubu, type CihazAnahtari, type CihazPaketi, type Icerik, type IstemciMesaj, type SunucuHataKodu } from '@sydv/shared';
import { ALICI_BEKLEME_GUN, type GecmisKayit } from '../ortak';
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
  /** Bağlantıya yazıldıysa true. */
  gonder(m: IstemciMesaj): boolean;
  /** Signal durumuna dokunan işler bu kuyrukta sırayla çalışır; `ad` işin türüdür (uzayan iş günlüğe bu adla yazılır). */
  sirala<T>(ad: string, f: () => Promise<T>): Promise<T>;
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
  /** Son denemede alıcının hiç cihazı yoktu: alıcı giriş yapınca yeniden denenir (bkz. aliciyiBekle). */
  aliciYok?: boolean;
}

/** Cihaz listesi değiştiği için reddedilen bir mesaj toplamda en çok bu kadar kez gönderilir. */
export const CIHAZ_DENEME = 2;
/** Bir teslim/okundu bildirimindeki en çok mesaj kimliği (paylaşılan şemadaki sınır). */
export { TOPLU_UST } from '@sydv/shared';
import { GRUP_KOPYA_UST, TOPLU_UST } from '@sydv/shared';

/** Geçici bir nedenle (anahtar ya da paket alınamadı, durum diske yazılamadı) gönderilemeyenler bağlantı açıkken bu aralıkla yeniden denenir. */
const YENIDEN_DENEME_MS = 30_000;
/** Alıcısının hiç cihazı olmayan mesajın bekleme süresi (bkz. aliciyiBekle). */
export const ALICI_BEKLEME_MS = ALICI_BEKLEME_GUN * 24 * 60 * 60 * 1000;

/** Geçmişe yazılan (metin / dosya) içerikler; okundu / teslim bildirimleri yazılmaz. */
const kayitli = (i: Icerik) => i.tur === 'metin' || i.tur === 'dosya';

/**
 * Giden mesaj kuyruğu (outbox). Her içerik sunucu "gonderildi" diyene kadar burada bekler:
 * bağlantı, anahtar ya da oturum yoksa sessizce bekler ve bağlanınca yeniden denenir; alıcının hiç cihazı yoksa
 * "bekliyor" olur ve alıcı giriş yapınca gönderilir. Deneme beklenmedik bir hatayla yarıda kalırsa (ör. Signal durumu
 * diske yazılamadı) mesaj yine kuyrukta kalır ve bir süre sonra yeniden denenir: hiçbir mesaj denenmeden bekletilmez.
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

  /**
   * Kuyruğa ekleyip hemen göndermeyi dener; şimdi sunucuya yazıldıysa true (yazılmadıysa kuyrukta kalır ve yeniden
   * denenir). Sonuç, gidip gitmediğini kullanıcıya söyleyen çağıran içindir (geçmiş aktarımı); mesajın durumu zaten
   * balonda görünür.
   */
  gonder(sohbetId: number, icerik: Icerik): Promise<boolean> {
    this.ekle(sohbetId, icerik);
    return this.dene(icerik.mesaj_id);
  }

  /** Bağlantı kurulunca: bekleyen her şey yeniden denenir. */
  hepsiniDene() {
    const sorulan = new Set<number>();
    for (const id of this.bekleyen.keys()) void this.dene(id, sorulan);
  }

  /**
   * Alıcısının giriş yapmasını bekleyenler yeniden denenir: birinin cihaz listesi değişti ya da sunucu değişiklikleri
   * haber vermeye yeni başladı (ondan önce giriş yapanın haberi kaçmış olabilir).
   */
  alicilariDene() {
    const sorulan = new Set<number>();
    for (const [id, b] of this.bekleyen) if (b.aliciYok) void this.dene(id, sorulan);
  }

  bekliyorMu(mesajId: string) {
    return this.bekleyen.has(mesajId);
  }

  /** Sunucu zarfı aldı. */
  async gonderildi(mesajId: string) {
    const b = this.bekleyen.get(mesajId);
    this.bekleyen.delete(mesajId);
    if (b && kayitli(b.icerik)) await this.sonucuYaz(b.sohbetId, mesajId, 'gonderildi');
  }

  /**
   * Kuyruktan çıkan mesajın sonucunu geçmişe yazar. O an yazılamazsa (kilitli dosya, dolu disk) bir süre sonra yeniden
   * dener: kuyrukta olmayan mesaj, yazılmazsa program kapanana dek "gönderiliyor"da kalırdı.
   */
  private async sonucuYaz(sohbetId: number, mesajId: string, durum: 'gonderildi' | 'hata'): Promise<void> {
    try {
      await this.b.durumGuncelle(sohbetId, mesajId, durum);
    } catch (e) {
      if (!this.b.ben()) return; // oturum kapandı
      yutVeKaydet('mesaj durumu yazılamadı, yeniden denenecek')(e);
      this.b.zamanla(() => void this.sonucuYaz(sohbetId, mesajId, durum), YENIDEN_DENEME_MS);
    }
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
    if (kayitli(b.icerik)) await this.sonucuYaz(b.sohbetId, mesajId, 'hata');
  }

  /** Cihazı olmayan alıcıyı bekleyen içerik: yazılan mesaj ve onun düzenlemesi. Ötekilerin alıcının yeni cihazında karşılığı yoktur. */
  private aliciyiBekler(i: Icerik) {
    return kayitli(i) || (i.tur === 'duzenle' && !!this.bekleyen.get(i.hedef_mesaj_id)?.aliciYok);
  }

  /**
   * Alıcının (grupta diğer üyelerin) hiç cihazı yok: mesaj kimse için şifrelenemez, sunucuda da bekleyemez. Kullanıcının
   * yazdığı mesaj kuyrukta "bekliyor" olarak kalır; alıcı giriş yapınca (`alicilariDene`), bağlantı yeniden kurulunca ya
   * da program açılınca gönderilir. Bekleyen mesajın düzenlemesi de onunla bekler ve ardından gider (bkz. aliciyiBekler).
   */
  private async aliciyiBekle(mesajId: string, b: Bekleyen) {
    const i = b.icerik;
    if (Date.now() - Date.parse(i.zaman) > ALICI_BEKLEME_MS) return this.birak(mesajId, b);
    b.aliciYok = true;
    if (kayitli(i)) await this.b.durumGuncelle(b.sohbetId, mesajId, 'bekliyor');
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
   * denenir. Alıcının hiç cihazı yoksa mesaj alıcıyı bekler (bkz. aliciyiBekle); silme, ifade, okundu ve gitmiş mesajın
   * düzenlemesi beklemez, yalnızca kendi öteki cihazlarıma gider. Alıcı kendi hesabımsa mesaj "gönderilemedi" olur.
   * `sorulan`: bu toplu denemede cihaz listesi yeniden sorulmuş sohbetler. Şimdi sunucuya yazıldıysa true döner.
   */
  dene(mesajId: string, sorulan = new Set<number>()): Promise<boolean> {
    return this.b.sirala('gönderim', () =>
      this.gondermeyiDene(mesajId, sorulan).then(
        (yazildi) => yazildi === true,
        (e: unknown) => {
          // Mesaj kaybolmadı, kuyrukta. Yeniden deneme planlanmazsa bağlantı yenilenene ya da program yeniden açılana dek
          // "gönderiliyor"da kalırdı.
          yutVeKaydet('mesaj gönderilemedi, yeniden denenecek')(e);
          this.sonraDene();
          return false;
        },
      ),
    );
  }

  /** Sunucuya yazıldıysa true; beklediği ya da bırakıldığı her yolda değer dönmez. */
  private async gondermeyiDene(mesajId: string, sorulan: Set<number>): Promise<boolean | void> {
    const b = this.bekleyen.get(mesajId);
    const ben = this.b.ben();
    const signal = this.b.signal();
    if (!b || !ben || !signal || !this.b.bagli()) return;
    // Boş liste de yeniden sorulur: cihazı olmayan kişi bu arada giriş yapmış olabilir. Toplu denemede (`sorulan`)
    // sohbet başına bir kez: aynı alıcıyı bekleyen her mesaj ayrı istek yapmaz.
    if (!this.b.anahtarlar(b.sohbetId)?.length && !sorulan.has(b.sohbetId)) {
      sorulan.add(b.sohbetId);
      await this.b.anahtarGetir(b.sohbetId).catch(yutVeKaydet('alıcı anahtarları'));
    }
    if (!this.b.anahtarlar(ben.kullanici_id)) await this.b.anahtarGetir(ben.kullanici_id).catch(yutVeKaydet('kendi anahtarlarım'));
    // Anahtarlar alınırken sohbet reddedilmiş olabilir (kişi yok, gruptan çıkarıldım).
    if (!this.bekleyen.has(mesajId)) return;
    // Alıcının bütün cihazları ve gönderenin diğer cihazları.
    const alici = this.b.anahtarlar(b.sohbetId);
    const digerCihazlarim = (this.b.anahtarlar(ben.kullanici_id) ?? []).filter((c) => c.cihaz_id !== ben.cihaz_id);
    const i = b.icerik;
    // Geçmiş aktarımı yalnızca kendi hedef cihazıma; geçmiş isteği ve hatırlatıcı değişikliği kendi öteki cihazlarımın
    // hepsine gider.
    const kendime = i.tur === 'gecmis' || i.tur === 'gecmis_iste' || i.tur === 'hatirlatici';
    if (!kendime && !alici) return this.sonraDene();
    const alicisiz = !kendime && !alici!.some((c) => c.kullanici_id !== ben.kullanici_id);
    // Kendi hesabıma adresli içeriği okuyabilecek başka kimse hiç olmayacak: beklemez, bırakılır (yoksa sonsuza dek
    // yeniden denenirdi).
    if (alicisiz && b.sohbetId === ben.kullanici_id) return this.birak(mesajId, b);
    if (alicisiz && this.aliciyiBekler(i)) return this.aliciyiBekle(mesajId, b);
    // Alıcı giriş yaptı: mesaj artık onu değil, gönderimi bekliyor.
    if (b.aliciYok) {
      b.aliciYok = false;
      if (kayitli(i)) await this.b.durumGuncelle(b.sohbetId, mesajId, 'gonderiliyor');
    }
    // Teslim bilgisi ve "çözülemedi" yalnızca karşı tarafı ilgilendirir: kendi diğer cihazlarım bu kopyayı okumadan atar.
    const yalnizAliciya = i.tur === 'teslim' || i.tur === 'cozulemedi';
    const hedefler = kendime
      ? digerCihazlarim.filter((c) => i.tur !== 'gecmis' || c.cihaz_id === i.hedef_cihaz_id)
      : yalnizAliciya
        ? alici!
        : [...alici!, ...digerCihazlarim];
    // Öteki bilgisayarım yoksa ona gidecek değişiklik (hatırlatıcı; alıcının cihazı yokken silme, ifade…) beklemez:
    // sonradan eklenen bilgisayar hepsini geçmişle alır.
    if (hedefler.length === 0) return i.tur === 'hatirlatici' || alicisiz ? this.birak(mesajId, b) : this.sonraDene();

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
      // Alıcının cihazı var ama oturumu kurulamadı: yalnızca kendi cihazlarıma gönderilmez, sunucu "gönderildi" der ama
      // alıcıya hiçbir şey ulaşmazdı.
      if (!kendime && !alicisiz && !hazir.some((c) => c.kullanici_id !== ben.kullanici_id)) return;
      for (const c of hazir) {
        const z = await signal.sifrele(metin, c.kullanici_id, c.cihaz_id, ben.kullanici_id, ben.cihaz_id);
        kopyalar.push({ cihaz_id: c.cihaz_id, govde: JSON.stringify(z) });
      }
    });
    if (kopyalar.length === 0) return this.sonraDene();
    b.deneme++;
    return this.b.gonder(
      grupMu(b.sohbetId)
        ? { t: 'grup_gonder', mesaj_id: mesajId, grup_id: sohbetGrubu(b.sohbetId), kopyalar: kopyalar.slice(0, GRUP_KOPYA_UST) }
        : { t: 'zarf_gonder', mesaj_id: mesajId, alici_kullanici_id: b.sohbetId, kopyalar },
    );
  }
}
