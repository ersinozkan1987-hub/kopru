import { KATLA } from '@sydv/shared';

/**
 * Duyuru metnindeki sade biçim: **kalın**, satır başında "- " (ya da "•") ile madde, "1. " ile numaralı liste;
 * http(s) adresleri bağlantı olur. Metin düz yazı olarak saklanır; HTML hiç üretilmez, parçalar React ile çizilir.
 */
export interface Parca {
  m: string;
  kalin?: true;
  bag?: true;
}
export type Blok = { t: 'p'; satirlar: Parca[][] } | { t: 'ul' | 'ol'; maddeler: Parca[][] };

/** Yön karakterleri adrese girmez: adresin içindeki bir RLO, gerisini tersten (başka bir adres gibi) çizdirirdi. */
const BAG = /https?:\/\/[^\s<>"'\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]+/g;
const SON_NOKTALAMA = /[.,;:!?)\]]+$/;

function baglantilar(m: string, kalin: boolean): Parca[] {
  const p: Parca[] = [];
  const ekle = (x: string, bag = false) => x && p.push({ m: x, ...(kalin && { kalin: true as const }), ...(bag && { bag: true as const }) });
  let son = 0;
  for (const e of m.matchAll(BAG)) {
    // Cümle sonundaki nokta, virgül ya da parantez adresin parçası sayılmaz.
    const adres = e[0].replace(SON_NOKTALAMA, '');
    ekle(m.slice(son, e.index));
    ekle(adres, true);
    son = e.index + adres.length;
  }
  ekle(m.slice(son));
  return p;
}

/**
 * Adresin gideceği site: "https://turkiye.gov.tr@kotu.example/" için "kotu.example". Latin harfi olmayanlar "xn--" ile yazılır:
 * benzer harfle kurulmuş ad gerçeğinden ayırt edilir. Geçersiz adreste null.
 */
export function adresSitesi(adres: string): string | null {
  try {
    return new URL(adres).host;
  } catch {
    return null;
  }
}

/** Sohbet mesajındaki http(s) adreslerini ayırır. Mesajda duyurudaki öteki biçimler (kalın, liste) yoktur. */
export const baglantiParcalari = (metin: string): Parca[] => baglantilar(metin, false);

export function satirIci(s: string): Parca[] {
  const p: Parca[] = [];
  let son = 0;
  for (const e of s.matchAll(/\*\*(\S(?:.*?\S)?)\*\*/g)) {
    p.push(...baglantilar(s.slice(son, e.index), false), ...baglantilar(e[1]!, true));
    son = e.index + e[0].length;
  }
  p.push(...baglantilar(s.slice(son), false));
  return p;
}

export function bicimle(metin: string): Blok[] {
  const bloklar: Blok[] = [];
  for (const satir of metin.split('\n')) {
    const madde = /^\s*[-•]\s+(.+)$/.exec(satir);
    const numara = madde ? null : /^\s*\d{1,3}[.)]\s+(.+)$/.exec(satir);
    const t = madde ? 'ul' : numara ? 'ol' : 'p';
    const icerik = satirIci((madde ?? numara)?.[1] ?? satir);
    const son = bloklar.at(-1);
    if (son?.t === 'p' && t === 'p') son.satirlar.push(icerik);
    else if (son && son.t !== 'p' && son.t === t) son.maddeler.push(icerik);
    else bloklar.push(t === 'p' ? { t, satirlar: [icerik] } : { t, maddeler: [icerik] });
  }
  // Listeye bitişik boş satırlar ayrıca boşluk açmasın.
  for (const b of bloklar)
    if (b.t === 'p') {
      while (b.satirlar.length && b.satirlar[0]!.length === 0) b.satirlar.shift();
      while (b.satirlar.length && b.satirlar.at(-1)!.length === 0) b.satirlar.pop();
    }
  return bloklar.filter((b) => b.t !== 'p' || b.satirlar.length > 0);
}

/** Yazma kutusunda seçimi **kalın** yapar; seçim yoksa imleci iki yıldız çiftinin arasına koyar. */
export function kalinYap(metin: string, bas: number, son: number): { metin: string; bas: number; son: number } {
  return { metin: `${metin.slice(0, bas)}**${metin.slice(bas, son)}**${metin.slice(son)}`, bas: bas + 2, son: son + 2 };
}

/** Seçimin değdiği satırları maddeye çevirir; hepsi zaten maddeyse işareti kaldırır. */
export function listeYap(metin: string, bas: number, son: number): { metin: string; bas: number; son: number } {
  const ilk = metin.lastIndexOf('\n', bas - 1) + 1;
  const bitis = metin.indexOf('\n', son);
  const sonu = bitis === -1 ? metin.length : bitis;
  const satirlar = metin.slice(ilk, sonu).split('\n');
  const hepsi = satirlar.every((s) => /^- /.test(s));
  const yeni = satirlar.map((s) => (hepsi ? s.slice(2) : /^- /.test(s) ? s : `- ${s}`)).join('\n');
  return { metin: metin.slice(0, ilk) + yeni + metin.slice(sonu), bas: ilk, son: ilk + yeni.length };
}

/** Başlık sayılan ilk satır: tümü kalın, içinde yıldız yok. */
const BASLIK = /^\*\*([^\s*](?:[^\n*]*[^\s*])?)\*\*[ \t]*(?:\n+|$)/;

/**
 * Duyurunun başlığı ayrı saklanmaz: metnin tümü kalın ilk satırıdır. Eski programlar onu kalın bir ilk satır olarak
 * gösterir. Başlığı olmayan (eski) duyuruda başlık null'dur.
 */
export function baslikAyir(metin: string): { baslik: string | null; govde: string } {
  const e = BASLIK.exec(metin);
  return e ? { baslik: e[1]!, govde: metin.slice(e[0].length) } : { baslik: null, govde: metin };
}

/** Başlık ve gövdeden saklanacak metin. Başlıktaki yıldızlar ve satır sonları atılır; boş başlık yazılmaz. */
export function baslikliMetin(baslik: string, govde: string): string {
  const b = baslik.replace(/\*/g, '').replace(/\s+/g, ' ').trim();
  const g = govde.trim();
  return b ? (g ? `**${b}**\n${g}` : `**${b}**`) : g;
}

/** Listedeki kısa önizleme: kalın ve madde işaretleri atılmış, satırları birleşmiş düz metin. */
export const duzMetin = (metin: string) =>
  metin
    .replace(/\*\*/g, '')
    .replace(/^\s*(?:[-•]|\d{1,3}[.)])\s+/gm, '')
    .replace(/\s+/g, ' ')
    .trim();

/* ---------- Sohbette arama ---------- */

/**
 * Aramada Türkçe harf ve büyük-küçük farkını kaldırır ("İŞ" → "is"). Uzunluğu korur: katlanmış metinde bulunan yer
 * asıl metinde de aynı konumdadır.
 */
export function katla(s: string): string {
  let t = '';
  for (const h of s) t += harfKatla(h);
  return t;
}

/** Harf → katlanmış hâli. Her harf bir kez hesaplanır: arama, her tuşta penceredeki bütün mesajları katlar. */
const katlanmis = new Map<string, string>();
function harfKatla(h: string): string {
  let k = katlanmis.get(h);
  if (k === undefined) {
    const kucuk = h.toLocaleLowerCase('tr-TR');
    const harf = kucuk.length === h.length ? kucuk : h;
    k = KATLA[harf] ?? harf;
    katlanmis.set(h, k);
  }
  return k;
}

/** Metni, aranan geçen ve geçmeyen parçalara böler; `aranan` katlanmış olmalıdır. */
export function bulunanParcalar(metin: string, aranan: string): { m: string; bulunan?: true }[] {
  if (!aranan) return [{ m: metin }];
  const k = katla(metin);
  const p: { m: string; bulunan?: true }[] = [];
  let son = 0;
  for (let i = k.indexOf(aranan); i !== -1; i = k.indexOf(aranan, i + aranan.length)) {
    if (i > son) p.push({ m: metin.slice(son, i) });
    p.push({ m: metin.slice(i, i + aranan.length), bulunan: true });
    son = i + aranan.length;
  }
  if (son < metin.length) p.push({ m: metin.slice(son) });
  return p;
}

/* ---------- Tarih ve saat ---------- */

// Biçimleyiciler bir kez kurulur. Seçenekli `toLocaleDateString` / `toLocaleTimeString` her çağrıda yenisini kurar;
// 500 mesajlık sohbetin her yeniden çiziminde bu, sürenin büyük kısmını alıyordu.
const SAAT = new Intl.DateTimeFormat('tr-TR', { hour: '2-digit', minute: '2-digit' });
const GUN_AY = new Intl.DateTimeFormat('tr-TR', { day: 'numeric', month: 'long' });
const GUN_AY_YIL = new Intl.DateTimeFormat('tr-TR', { day: 'numeric', month: 'long', year: 'numeric' });
const GUN_KISA_AY = new Intl.DateTimeFormat('tr-TR', { day: 'numeric', month: 'short' });
const HAFTA_GUNU = new Intl.DateTimeFormat('tr-TR', { weekday: 'short' });
const HAFTA_GUNU_UZUN = new Intl.DateTimeFormat('tr-TR', { weekday: 'long' });

/** "14:05" */
export const saatYaz = (t: Date) => SAAT.format(t);
/** "5 Aralık" */
export const gunAyYaz = (t: Date) => GUN_AY.format(t);
/** "5 Aralık 2025" */
export const gunAyYilYaz = (t: Date) => GUN_AY_YIL.format(t);
/** "5 Ara" */
export const gunKisaAyYaz = (t: Date) => GUN_KISA_AY.format(t);
/** "Cmt" */
export const haftaGunuYaz = (t: Date) => HAFTA_GUNU.format(t);

/** Takvim gününün (yerel saatle) sayısal anahtarı: iki zamanın aynı güne düşüp düşmediği yazı kurmadan anlaşılır. */
export const gunAnahtari = (t: Date) => t.getFullYear() * 10_000 + t.getMonth() * 100 + t.getDate();

/** Sohbetteki gün çipi: "Bugün", "Dün", "5 Aralık"; başka yıldaysa yılıyla. `simdi` her çizimde yeniden verilir. */
export function gunEtiketi(t: Date, simdi: Date): string {
  const a = gunAnahtari(t);
  if (a === gunAnahtari(simdi)) return 'Bugün';
  if (a === gunAnahtari(new Date(simdi.getFullYear(), simdi.getMonth(), simdi.getDate() - 1))) return 'Dün';
  return t.getFullYear() === simdi.getFullYear() ? gunAyYaz(t) : gunAyYilYaz(t);
}

/** Konusu yazılmayan çoklu sohbetin adı, açıldığı anla: "Sohbet · 28 Aralık 16:30". Üyeler değişse de doğru kalır. */
export const konusuzSohbetAdi = (t: Date) => `Sohbet · ${gunAyYaz(t)} ${saatYaz(t)}`;

/** Hatırlatıcı zamanı: "Bugün 14:00", "Yarın 09:00", "Dün 16:30", "18 Aralık Cuma 09:00"; başka yıldaysa "5 Ocak 2028 09:00". */
export function zamanEtiketi(t: Date, simdi: Date): string {
  const a = gunAnahtari(t);
  const gun = (ek: number) => gunAnahtari(new Date(simdi.getFullYear(), simdi.getMonth(), simdi.getDate() + ek));
  const ad =
    a === gun(0) ? 'Bugün'
    : a === gun(1) ? 'Yarın'
    : a === gun(-1) ? 'Dün'
    : t.getFullYear() === simdi.getFullYear() ? `${gunAyYaz(t)} ${HAFTA_GUNU_UZUN.format(t)}`
    : gunAyYilYaz(t);
  return `${ad} ${saatYaz(t)}`;
}

const iki = (n: number) => String(n).padStart(2, '0');
/** `<input type="date">` değeri (yerel): "2026-12-10". */
export const tarihGirdisi = (t: Date) => `${t.getFullYear()}-${iki(t.getMonth() + 1)}-${iki(t.getDate())}`;
/** `<input type="time">` değeri: "14:05". */
export const saatGirdisi = (t: Date) => `${iki(t.getHours())}:${iki(t.getMinutes())}`;
/** `<input type="datetime-local">` değeri (yerel): "2026-12-10T14:05". */
export const tarihSaatGirdisi = (t: Date) => `${tarihGirdisi(t)}T${saatGirdisi(t)}`;
/** `<input type="datetime-local">` değerinden yerel an (epoch ms); boş ya da geçersizse null. */
export const tarihSaatten = (d: string) => girdidenZaman(d.slice(0, 10), d.slice(11));
/** `<input type="date">` değerinden o günün yerel başlangıcı; boş ya da geçersizse null. */
export const tarihten = (d: string) => girdidenZaman(d, '00:00');
/** `a` gününden `b` gününe kaç takvim günü var (yerel; saatlere ve yaz saatine bakılmaz). */
export const gunFarki = (a: Date, b: Date) =>
  Math.round((Date.UTC(b.getFullYear(), b.getMonth(), b.getDate()) - Date.UTC(a.getFullYear(), a.getMonth(), a.getDate())) / 86_400_000);
/** `t` gününden `gun` gün sonraki günün yerel başlangıcı. */
export const gunSonra = (t: Date, gun: number) => new Date(t.getFullYear(), t.getMonth(), t.getDate() + gun);
/**
 * Duyurunun son günü: sunucu bitişi son günün ertesi gece yarısına (Türkiye saatiyle) yazar, bu yüzden bir an öncesi
 * son gündür.
 */
export const duyuruSonGunu = (bitis: string) => new Date(Date.parse(bitis) - 1);
/** Tarih ve saat girdilerinden yerel an (epoch ms); biri boş ya da geçersizse null. */
export function girdidenZaman(tarih: string, saat: string): number | null {
  const t = /^(\d{4})-(\d{2})-(\d{2})$/.exec(tarih);
  const s = /^(\d{2}):(\d{2})/.exec(saat);
  if (!t || !s) return null;
  const z = new Date(Number(t[1]), Number(t[2]) - 1, Number(t[3]), Number(s[1]), Number(s[2])).getTime();
  return Number.isFinite(z) ? z : null;
}
