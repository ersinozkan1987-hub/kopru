import { gunluk } from './gunluk';

/** Bir iş bu kadar sürer ya da sırada bu kadar beklerse günlüğe yazılır. */
export const YAVAS_IS_MS = 10_000;

const sn = (ms: number) => Math.round(ms / 1000);

/** O an süren işlem türleri (dosya, ağ, zamanlayıcı…): takılan işin neyi beklediğini gösterir. */
const acikKaynaklar = () => [...new Set(process.getActiveResourcesInfo())].sort().join(', ');

/**
 * İşleri geliş sırasıyla, birer birer yürütür. Signal oturum durumu her mesajda ilerlediği için şifreleme, çözme ve
 * sunucu mesajları tek sıradadır. Bedeli: bir iş uzarsa arkasındaki her şey bekler; mesaj gitmez, gelen işlenmez,
 * gönderilmiş mesajın işareti ilerlemez. O yüzden uzayan iş adıyla `hata.log`'a yazılır: "mesajım saat işaretinde
 * kaldı" şikâyetinde neyin beklediği oradan okunur. İş adı türdür (gönderim, zarflar…); içerik ya da kişi yazılmaz.
 */
export class IsSirasi {
  private son: Promise<unknown> = Promise.resolve();
  /** Sırası gelmemiş iş sayısı (süren iş sayılmaz). */
  private bekleyen = 0;
  private sonBirikme = 0;

  constructor(
    private readonly yaz: (metin: string) => void = gunluk,
    private readonly esikMs = YAVAS_IS_MS,
  ) {}

  /** İşi sıraya ekler; sonucu (ya da hatası) işin kendisininkidir. Hata veren iş sonrakileri durdurmaz. */
  ekle<T>(ad: string, f: () => Promise<T>): Promise<T> {
    this.bekleyen++;
    const girdi = Date.now();
    const p = this.son.then(() => this.yurut(ad, f, girdi));
    this.son = p.catch(() => {});
    return p;
  }

  private async yurut<T>(ad: string, f: () => Promise<T>, girdi: number): Promise<T> {
    this.bekleyen--;
    const basla = Date.now();
    // İşler tek tek kısa ama toplamı uzunsa: bekleyen her iş ayrı satır açmasın diye aralıkla bir kez yazılır.
    if (basla - girdi >= this.esikMs && basla - this.sonBirikme >= this.esikMs) {
      this.sonBirikme = basla;
      this.yaz(`sıra birikti: "${ad}" ${sn(basla - girdi)} sn bekledi; arkasında ${this.bekleyen} iş`);
    }
    const uyari = setTimeout(
      () => this.yaz(`sıra bekliyor: "${ad}" ${sn(this.esikMs)} sn'dir sürüyor; arkasında ${this.bekleyen} iş; açık: ${acikKaynaklar()}`),
      this.esikMs,
    );
    try {
      return await f();
    } finally {
      clearTimeout(uyari);
      const sure = Date.now() - basla;
      if (sure >= this.esikMs) this.yaz(`sıra açıldı: "${ad}" ${sn(sure)} sn sürdü`);
    }
  }
}
