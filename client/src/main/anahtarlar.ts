import type { CihazAnahtari } from '@sydv/shared';
import type { Kimlik } from './depo';

/** Grup cihaz listesi bu süreden eskiyse göndermeden önce yenilenir (yeni üyeler mesajı kaçırmasın). */
export const GRUP_ANAHTAR_OMRU_MS = 2 * 60 * 1000;
/** Grup listesi alınamadıysa alındı yolunda bu süre boyunca yeniden sorulmaz. */
export const GRUP_HATA_BEKLEME_MS = 60 * 1000;

export interface AnahtarBaglami {
  /** Bu cihazın kimliği; `bilinen` (kişi → cihaz → kimlik anahtarı) burada tutulur ve güncellenir. */
  kimlik: () => Pick<Kimlik, 'kullanici_id' | 'cihaz_id' | 'bilinen' | 'yeni_cihazlar'>;
  /** Güncellenen `bilinen` kaydını diske yazar. */
  kaydet: () => Promise<void>;
  /** Kişinin sunucuda yayımlanan cihaz anahtarları. */
  kisiAnahtarlari: (kullaniciId: number) => Promise<CihazAnahtari[]>;
  /** Grubun bütün üyelerinin cihaz anahtarları (kendi cihazlarım dahil). */
  grupAnahtarlari: (grupId: number) => Promise<CihazAnahtari[]>;
  /** Kişiyle sohbete bilgi satırı düşer (anahtar değişti, yeni cihaz). */
  bilgi: (kullaniciId: number, metin: string) => Promise<void>;
  bildirim: (baslik: string, metin: string) => void;
  /** Hesabıma eklenip henüz tanınmamış cihazların listesi değişti: pencere uyarıyı gösterir ya da kaldırır. */
  yeniCihazlar: (liste: number[]) => void;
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
  /** Bu bilgisayardan (PIN ile) onaylanan cihazlar: hesaba eklendiklerinde uyarılmaz. */
  private onaylananlar = new Set<number>();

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

  /**
   * `onayla` bu bilgisayardan yeni cihazımı onaylar. Cihaz önceden işaretlenir: sunucunun "cihazlar değişti" haberi
   * onay isteğinin yanıtından önce gelebilir.
   */
  async onaylarken<T>(cihazId: number, onayla: () => Promise<T>): Promise<T> {
    this.onaylananlar.add(cihazId);
    try {
      return await onayla();
    } catch (e) {
      this.onaylananlar.delete(cihazId);
      throw e;
    }
  }

  /** Hesabıma başka yerden eklenen, bu bilgisayarda henüz "tanıyorum" denmemiş cihazlar. */
  yeniCihazlar(): number[] {
    return this.b.kimlik().yeni_cihazlar ?? [];
  }

  /** Kullanıcı eklenen cihazları tanıdığını bildirdi: uyarı kalkar. */
  async tanindi() {
    if (this.yeniCihazlar().length === 0) return;
    this.b.kimlik().yeni_cihazlar = [];
    await this.b.kaydet();
    this.b.yeniCihazlar([]);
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
    const benim = kullaniciId === kimlik.kullanici_id;
    const onceki = kimlik.bilinen[kullaniciId];
    const yeni: Record<string, string> = {};
    for (const c of liste) yeni[c.cihaz_id] = c.kimlik_pub;
    const eklenenler: number[] = [];
    if (onceki) {
      for (const c of liste) {
        const eski = onceki[c.cihaz_id];
        if (benim && c.cihaz_id === kimlik.cihaz_id) continue;
        if (eski && eski !== c.kimlik_pub)
          await this.b.bilgi(kullaniciId, '⚠ Bu kişinin bir cihazının güvenlik anahtarı değişti. Güvenlik numarasını kişiyle doğrulayın.');
        else if (!eski && !benim) await this.b.bilgi(kullaniciId, 'Bu kişi yeni bir cihazdan giriş yaptı; güvenlik numarası değişti.');
        else if (!eski && !this.onaylananlar.delete(c.cihaz_id)) eklenenler.push(c.cihaz_id);
      }
    }
    kimlik.bilinen[kullaniciId] = yeni;
    if (benim) this.yeniCihazlariIsle(eklenenler, yeni);
    return !onceki || Object.keys(onceki).length !== liste.length || liste.some((c) => onceki[c.cihaz_id] !== c.kimlik_pub);
  }

  /**
   * Hesabıma eklenen cihazlar bildirilir ve kullanıcı "tanıyorum" diyene kadar saklanır: bildirim gözden kaçabilir
   * (bilgisayar kapalıydı, kilitliydi), uyarı kaçmamalı. Oturumu kapanan cihaz listeden düşer.
   * Liste kimlik kaydındadır; `isle` cihaz sayısı değiştiği için true döner ve kayıt diske yazılır.
   */
  private yeniCihazlariIsle(eklenenler: number[], suankiler: Record<string, string>) {
    const kimlik = this.b.kimlik();
    const onceki = kimlik.yeni_cihazlar ?? [];
    const liste = [...onceki, ...eklenenler].filter((id) => id in suankiler);
    if (eklenenler.length > 0)
      this.b.bildirim('Yeni bilgisayar', 'Hesabınıza yeni bir bilgisayar eklendi. Siz eklemediyseniz Köprü’yü açıp o bilgisayarın oturumunu kapatın.');
    if (liste.length === onceki.length && eklenenler.length === 0) return;
    kimlik.yeni_cihazlar = liste;
    this.b.yeniCihazlar(liste);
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
    this.onaylananlar.clear();
  }
}
