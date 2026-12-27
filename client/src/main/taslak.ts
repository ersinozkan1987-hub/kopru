/**
 * Yarım yazı güncellemenin kendiliğinden kurulmasını en çok bu kadar bekletir (araya hafta sonu girse de korunsun). Daha
 * uzun süre dokunulmayan yazı bekletmez: bir pencerede unutulan tek harf bilgisayarı eski sürümde tutardı.
 */
export const TASLAK_BEKLEME_MS = 3 * 24 * 60 * 60_000;

/**
 * Gönderilmemiş yazı duran pencereler (duyuru taslağı, sohbette yazılan, yeni hatırlatıcı). Yazılanlar bellektedir,
 * diske yazılmaz: bilgisayar boştayken kurulan güncelleme programı yeniden açar, onları sormadan silerdi.
 */
export class Taslaklar<P> {
  /** Pencere → yazısının son değiştiği an. */
  private readonly anlar = new Map<P, number>();

  bildir(pencere: P, dolu: boolean, simdi: number) {
    if (dolu) this.anlar.set(pencere, simdi);
    else this.anlar.delete(pencere);
  }

  /** Kendiliğinden kurulum şimdi beklemeli mi. */
  bekletir(simdi: number): boolean {
    return [...this.anlar.values()].some((an) => simdi - an < TASLAK_BEKLEME_MS);
  }
}
