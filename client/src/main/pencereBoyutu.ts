/** Pencerenin genişliği ve yüksekliği (ekran noktası; Windows'un ölçeklemesi Electron'da hesaba katılmıştır). */
export interface Boyut {
  genislik: number;
  yukseklik: number;
}

/** Ekranın görev çubuğu dışında kalan, kullanılabilir alanı (Electron `Display.workArea`). */
export interface Alan {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** İlk açılışta sohbet penceresi yataydır (kullanıcının isteği): uzun mesaj satırları geniş balonlarda az satıra sığar. */
export const SOHBET_VARSAYILAN: Boyut = { genislik: 920, yukseklik: 600 };
export const SOHBET_EN_KUCUK: Boyut = { genislik: 380, yukseklik: 400 };
/** Pencere ekranın kenarlarına dayanmasın diye her yanda bırakılan boşluk. */
const KENAR = 24;

/** Ayar dosyasından gelen değer: iki sonlu, artı sayı değilse yok sayılır (dosya elle bozulmuş olabilir). */
export function gecerliBoyut(v: unknown): Boyut | null {
  if (!v || typeof v !== 'object') return null;
  const { genislik, yukseklik } = v as Record<string, unknown>;
  const sayi = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n) && n > 0;
  return sayi(genislik) && sayi(yukseklik) ? { genislik: Math.round(genislik), yukseklik: Math.round(yukseklik) } : null;
}

/**
 * Açılacak sohbet penceresinin yeri ve boyutu. Kullanıcının son bıraktığı boyut (yoksa varsayılan) ekranın
 * kullanılabilir alanına sığacak kadar küçültülür, en küçük boyuttan aşağı inmez; pencere alanın ortasına konur.
 * Büyük ekranda bırakılan boyut dizüstünde açılınca ekrandan taşmaz.
 */
export function sohbetPenceresiYeri(kayitli: unknown, alan: Alan): { x: number; y: number; width: number; height: number } {
  const b = gecerliBoyut(kayitli) ?? SOHBET_VARSAYILAN;
  const width = Math.max(SOHBET_EN_KUCUK.genislik, Math.min(b.genislik, alan.width - 2 * KENAR));
  const height = Math.max(SOHBET_EN_KUCUK.yukseklik, Math.min(b.yukseklik, alan.height - 2 * KENAR));
  return { x: alan.x + Math.round((alan.width - width) / 2), y: alan.y + Math.round((alan.height - height) / 2), width, height };
}
