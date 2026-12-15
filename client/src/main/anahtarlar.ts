import type { CihazAnahtari } from '@sydv/shared';
import type { Kimlik } from './depo';

/** Grup cihaz listesi bu süreden eskiyse göndermeden önce yenilenir (yeni üyeler mesajı kaçırmasın). */
export const GRUP_ANAHTAR_OMRU_MS = 2 * 60 * 1000;
/** Grup listesi alınamadıysa alındı yolunda bu süre boyunca yeniden sorulmaz. */
export const GRUP_HATA_BEKLEME_MS = 60 * 1000;

export interface AnahtarBaglami {
  /** Bu cihazın kimliği; `bilinen` (kişi → cihaz → kimlik anahtarı) burada tutulur ve güncellenir. */
  kimlik: () => Pick<Kimlik, 'kullanici_id' | 'cihaz_id' | 'bilinen'>;
  /** Güncellenen `bilinen` kaydını diske yazar. */
  kaydet: () => Promise<void>;
  /** Kişinin sunucuda yayımlanan cihaz anahtarları. */
  kisiAnahtarlari: (kullaniciId: number) => Promise<CihazAnahtari[]>;
  /** Grubun bütün üyelerinin cihaz anahtarları (kendi cihazlarım dahil). */
  grupAnahtarlari: (grupId: number) => Promise<CihazAnahtari[]>;
  /** Kişiyle sohbete bilgi satırı düşer (anahtar değişti, yeni cihaz). */
  bilgi: (kullaniciId: number, metin: string) => Promise<void>;
  bildirim: (baslik: string, metin: string) => void;
  simdi?: () => number;
}

/**
 * Karşı cihazların kimlik anahtarları (ilk görülen güvenilir: TOFU). Sunucudan gelen her liste, bu cihazın daha önce
 * gördüğüyle karşılaştırılır; değişen ya da yeni eklenen cihaz kullanıcıya bildirilir.
 */
export class AnahtarDefteri {
  private kisiler = new Map<number, CihazAnahtari[]>();
  /** Grup → mesajın şifreleneceği cihazlar (diğer üyelerin); kısa süre geçerlidir, üyeler değişince silinir. */
  private gruplar = new Map<number, { zaman: number; cihazlar: CihazAnahtari[] }>();
  /** Grup → listesinin en son alınamadığı an. */
  private grupHatalari = new Map<number, number>();

  constructor(private readonly b: AnahtarBaglami) {}

  private simdi() {
    return (this.b.simdi ?? Date.now)();
  }

  /** Kişinin bilinen cihazları; henüz alınmadıysa undefined. */
  cihazlar(kullaniciId: number): CihazAnahtari[] | undefined {
    return this.kisiler.get(kullaniciId);
  }

  cihaz(kullaniciId: number, cihazId: number): CihazAnahtari | undefined {
    return this.kisiler.get(kullaniciId)?.find((c) => c.cihaz_id === cihazId);
  }

  /** Kişinin cihaz listesini sunucudan alır, karşılaştırır ve kaydeder. */
  async getir(kullaniciId: number): Promise<CihazAnahtari[]> {
    const liste = await this.b.kisiAnahtarlari(kullaniciId);
    if (await this.isle(kullaniciId, liste)) await this.b.kaydet();
    return liste;
  }

  /**
   * Bir kişinin sunucudan gelen cihaz listesini kaydeder; bilinenle karşılaştırıp değişiklikleri bildirir.
   * Bilinen kayıt değiştiyse true döner: diske yalnızca o zaman yazılır (liste çoğu kez aynı gelir).
   */
  private async isle(kullaniciId: number, liste: CihazAnahtari[]): Promise<boolean> {
    this.kisiler.set(kullaniciId, liste);
    const kimlik = this.b.kimlik();
    const onceki = kimlik.bilinen[kullaniciId];
    const yeni: Record<string, string> = {};
    for (const c of liste) yeni[c.cihaz_id] = c.kimlik_pub;
    if (onceki) {
      for (const c of liste) {
        const eski = onceki[c.cihaz_id];
        const kendiCihazim = kullaniciId === kimlik.kullanici_id && c.cihaz_id === kimlik.cihaz_id;
        if (kendiCihazim) continue;
        if (eski && eski !== c.kimlik_pub)
          await this.b.bilgi(kullaniciId, '⚠ Bu kişinin bir cihazının güvenlik anahtarı değişti. Güvenlik numarasını kişiyle doğrulayın.');
        else if (!eski && kullaniciId !== kimlik.kullanici_id)
          await this.b.bilgi(kullaniciId, 'Bu kişi yeni bir cihazdan giriş yaptı; güvenlik numarası değişti.');
        else if (!eski) this.b.bildirim('Yeni cihaz', 'Hesabınıza yeni bir cihaz eklendi. Siz değilseniz yöneticinize bildirin.');
      }
    }
    kimlik.bilinen[kullaniciId] = yeni;
    return !onceki || Object.keys(onceki).length !== liste.length || liste.some((c) => onceki[c.cihaz_id] !== c.kimlik_pub);
  }

  /** Grup mesajının şifreleneceği diğer üyelerin cihazları; bilinmiyor ya da eskimişse undefined. */
  grupHedefleri(grupId: number): CihazAnahtari[] | undefined {
    const k = this.gruplar.get(grupId);
    return k && this.simdi() - k.zaman < GRUP_ANAHTAR_OMRU_MS ? k.cihazlar : undefined;
  }

  /** Grubun bütün üyelerinin cihaz anahtarlarını tek istekte alır (kişi kişi istemek yerine). */
  async grupGetir(grupId: number) {
    const liste = await this.b.grupAnahtarlari(grupId);
    const kisiBasina = new Map<number, CihazAnahtari[]>();
    for (const c of liste) kisiBasina.set(c.kullanici_id, [...(kisiBasina.get(c.kullanici_id) ?? []), c]);
    let degisti = false;
    for (const [kul, cihazlar] of kisiBasina) degisti = (await this.isle(kul, cihazlar)) || degisti;
    if (degisti) await this.b.kaydet();
    const benimId = this.b.kimlik().kullanici_id;
    this.gruplar.set(grupId, { zaman: this.simdi(), cihazlar: liste.filter((c) => c.kullanici_id !== benimId) });
  }

  /** Mesajın şifrelendiği diğer üyeler (cihazı olanlar): "herkese ulaştı / herkes okudu" bunlara göre hesaplanır. */
  async grupDigerUyeleri(grupId: number, hata: (e: unknown) => void): Promise<number[]> {
    // Liste alınamadıysa (gruptan çıktım, bağlantı yok) bir süre yeniden sorulmaz: tek bir okundu bildirimi yüzlerce
    // mesaj kimliği taşır ve her biri için ayrı istek, sunucu mesajları kuyruğunu onlarca saniye bekletirdi.
    const sonHata = this.grupHatalari.get(grupId);
    if (!this.grupHedefleri(grupId) && (sonHata === undefined || this.simdi() - sonHata >= GRUP_HATA_BEKLEME_MS))
      await this.grupGetir(grupId).then(
        () => void this.grupHatalari.delete(grupId),
        (e: unknown) => {
          this.grupHatalari.set(grupId, this.simdi());
          hata(e);
        },
      );
    return [...new Set((this.gruplar.get(grupId)?.cihazlar ?? []).map((c) => c.kullanici_id))];
  }

  /** Grubun (ya da hepsinin) cihaz listesi eskidi: sonraki gönderimde yeniden alınır. */
  grupUnut(grupId?: number) {
    if (grupId === undefined) {
      this.gruplar.clear();
      this.grupHatalari.clear();
    } else {
      this.gruplar.delete(grupId);
      this.grupHatalari.delete(grupId);
    }
  }

  temizle() {
    this.kisiler.clear();
    this.gruplar.clear();
    this.grupHatalari.clear();
  }
}
