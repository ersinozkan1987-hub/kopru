/**
 * Güncelleme kurulumunun sonucu programın içinden görülemez: kurulum dosyası başlatılır ve program kapanır.
 * Kurulum sonuçsuz kalırsa (antivirüs dosyayı sildi, kurulum yarıda kaldı, Windows izni verilmedi) program
 * yeniden açıldığında hâlâ eski sürümdür. Bu yüzden her deneme kurulumdan önce ayar dosyasına yazılır ve sonraki
 * açılışta çalışan sürümle karşılaştırılır.
 *
 * Art arda EN_COK_DENEME deneme sonuçsuz kalırsa program güncellemeyi kendiliğinden kurmayı bırakır ve eski sürümle
 * açılır: yoksa her açılışta yeniden kurmayı deneyip kapanır, mesajlaşma hiç başlamaz. Kullanıcı isterse yeniden
 * dener ("Yeniden dene") ya da kurulum dosyasını kılavuzdan indirip elle kurar; kurulum başarılı olunca kayıt silinir
 * ve kendiliğinden güncelleme sürer.
 */
export interface KurulumDenemesi {
  /** Kurulmaya çalışılan son sürüm. */
  surum: string;
  /** Art arda sonuçsuz kalan deneme sayısı (sürüm değişse de sayılır: engel bilgisayardadır, sürümde değil). */
  sayi: number;
  zaman: number;
}

export const EN_COK_DENEME = 2;

const sayilar = (s: string) => s.split('.').map((x) => parseInt(x, 10) || 0);
/** "0.1.10", "0.1.9"dan yenidir. */
export function dahaYeni(a: string, b: string): boolean {
  const [x, y] = [sayilar(a), sayilar(b)];
  for (let i = 0; i < Math.max(x.length, y.length); i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) > (y[i] ?? 0);
  return false;
}

/** Kayıtlı deneme sonuçsuz mu kaldı: denenen sürüm, çalışan sürümden hâlâ yeni. */
export const sonucsuz = (d: KurulumDenemesi | undefined, calisan: string): d is KurulumDenemesi => !!d && dahaYeni(d.surum, calisan);

/** Bu bilgisayarda güncelleme kendiliğinden kurulmaz (kullanıcı isterse dener). */
export const kurulamiyor = (d: KurulumDenemesi | undefined, calisan: string): boolean => sonucsuz(d, calisan) && d.sayi >= EN_COK_DENEME;

/** Kurulumdan hemen önce yazılacak kayıt. */
export const sonrakiDeneme = (d: KurulumDenemesi | undefined, calisan: string, surum: string, simdi: number): KurulumDenemesi => ({
  surum,
  sayi: (sonucsuz(d, calisan) ? d.sayi : 0) + 1,
  zaman: simdi,
});
