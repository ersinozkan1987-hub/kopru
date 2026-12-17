/**
 * Hatırlatıcıların türleri ve tekrar hesabı. Saf modül: ana süreç de arayüz de kullanır; Electron'a, dosyaya ve
 * saate bağlı değildir (şimdiki zaman parametreyle verilir). Bütün zamanlar epoch milisaniyesidir; takvim hesabı
 * bilgisayarın yerel saatiyle yapılır.
 */

export type Onem = 'normal' | 'onemli' | 'acil';

/**
 * Tekrar kuralı. Günler 1 = Pazartesi … 7 = Pazar.
 * - aralik: her `dk` dakikada bir (saat = 60 dakika); takvime değil geçen süreye bakar.
 * - hafta: `her` haftada bir, seçili günlerde; hafta Pazartesi başlar.
 * - ay: `her` ayda bir, ayın `gun`. günü; ay kısaysa son güne düşer (31 = "son gün"). Yıllık tekrar 12 aydır.
 * - ayGunu: `her` ayda bir, ayın `sira`. (-1 = son) haftanın günü ya da iş günü (Pzt–Cum; resmî tatil bilinmez).
 */
export type Tekrar =
  | { t: 'aralik'; dk: number }
  | { t: 'gun'; her: number }
  | { t: 'hafta'; her: number; gunler: number[] }
  | { t: 'ay'; her: number; gun: number }
  | { t: 'ayGunu'; her: number; sira: 1 | 2 | 3 | 4 | -1; gun: number | 'isgunu' };

/** tarih: 'YYYY-AA-GG', o gün dahil. kez: serinin ilk `kez` zamanı (kaçırılanlar da sayılır). */
export type Bitis = { tarih: string } | { kez: number };

/** Pencereden gelen, kullanıcının belirlediği alanlar. */
export interface HatirlaticiGirdi {
  baslik: string;
  not?: string;
  onem: Onem;
  /** Tek seferlikte hatırlatma zamanı; tekrarlıda serinin çıpası (ilk tekrar bu andan önce olamaz). */
  baslangic: number;
  tekrar?: Tekrar;
  bitis?: Bitis;
}

export interface Hatirlatici extends HatirlaticiGirdi {
  id: string;
  /** Bekleyen planlı zaman. Tekrarlıda tamamlanınca sıradakine ilerler; kaçırılan tekrarlar birikmez. */
  zaman: number;
  /** Bekleyen uyarı bu zamana ertelendi. */
  ertelendi?: number;
  /** Tek seferlik tamamlandı ya da tekrarın serisi bitti. */
  tamamlandi?: number;
  olusturma: number;
  /** Son değişiklik anı: bilgisayarlar arasında eşitlenirken son değişiklik geçerli olur. Yoksa `olusturma`. */
  degisti?: number;
}

export const ONEM_ADLARI: Record<Onem, string> = { normal: 'Normal', onemli: 'Önemli', acil: 'Acil' };
export const GUN_ADLARI = ['Pazartesi', 'Salı', 'Çarşamba', 'Perşembe', 'Cuma', 'Cumartesi', 'Pazar'] as const;
export const GUN_KISA = ['Pzt', 'Sal', 'Çar', 'Per', 'Cum', 'Cmt', 'Paz'] as const;
export const SIRA_ADLARI = { 1: 'ilk', 2: '2.', 3: '3.', 4: '4.', [-1]: 'son' } as const;
const GUN_IYELIK = ['pazartesisi', 'salısı', 'çarşambası', 'perşembesi', 'cuması', 'cumartesisi', 'pazarı'];
const AY_ADLARI = ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık'];

/* ---------- Tekrar hesabı ---------- */

const DK = 60_000;
const tam = (n: number) => Math.max(1, Math.floor(n) || 1);
/** Yerel takvim gününün sıra numarası (yaz saati uygulamasından etkilenmez). */
const gunNo = (t: Date) => Math.round(Date.UTC(t.getFullYear(), t.getMonth(), t.getDate()) / 86_400_000);
const haftaGunu = (t: Date) => ((t.getDay() + 6) % 7) + 1;
const aySonu = (yil: number, ay: number) => new Date(yil, ay + 1, 0).getDate();

type Takvimli = Exclude<Tekrar, { t: 'aralik' }>;

function seciliGunler(tekrar: Extract<Tekrar, { t: 'hafta' }>, cipa: Date): number[] {
  const g = [...new Set(tekrar.gunler.filter((x) => Number.isInteger(x) && x >= 1 && x <= 7))].sort((a, b) => a - b);
  return g.length > 0 ? g : [haftaGunu(cipa)];
}

/** `p`. dönemin (0 = çıpanın günü, haftası ya da ayı) zamanları, artan sırada; saat çıpanın saatidir. */
function donem(tekrar: Takvimli, cipa: Date, p: number): number[] {
  const an = (yil: number, ay: number, gun: number) =>
    new Date(yil, ay, gun, cipa.getHours(), cipa.getMinutes(), cipa.getSeconds(), cipa.getMilliseconds()).getTime();
  const [yil, ay] = [cipa.getFullYear(), cipa.getMonth()];
  const her = tam(tekrar.her);
  if (tekrar.t === 'gun') return [an(yil, ay, cipa.getDate() + p * her)];
  if (tekrar.t === 'hafta') {
    const pazartesi = cipa.getDate() - (haftaGunu(cipa) - 1) + p * her * 7;
    return seciliGunler(tekrar, cipa).map((g) => an(yil, ay, pazartesi + g - 1));
  }
  const ilk = new Date(yil, ay + p * her, 1);
  const [y, a] = [ilk.getFullYear(), ilk.getMonth()];
  const son = aySonu(y, a);
  if (tekrar.t === 'ay') return [an(y, a, Math.min(tam(tekrar.gun), son))];
  const uyan: number[] = [];
  for (let g = 1; g <= son; g++) {
    const hg = haftaGunu(new Date(y, a, g));
    if (tekrar.gun === 'isgunu' ? hg <= 5 : hg === tekrar.gun) uyan.push(g);
  }
  // Her ayda bir günün en az dördü vardır; geçersiz bir sıra ya da gün verilirse sonuncuya düşer.
  return [an(y, a, (tekrar.sira === -1 ? undefined : uyan[tekrar.sira - 1]) ?? uyan.at(-1) ?? son)];
}

/** `s` anının düştüğü dönemin sıra numarası (yaklaşık; arayan bir önceki dönemden başlar). */
function donemTahmini(tekrar: Takvimli, cipa: Date, s: Date): number {
  const her = tam(tekrar.her);
  if (tekrar.t === 'gun') return Math.floor((gunNo(s) - gunNo(cipa)) / her);
  if (tekrar.t === 'hafta') return Math.floor((gunNo(s) - (gunNo(cipa) - (haftaGunu(cipa) - 1))) / (7 * her));
  return Math.floor(((s.getFullYear() - cipa.getFullYear()) * 12 + s.getMonth() - cipa.getMonth()) / her);
}

function gunSonu(tarih: string): number {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(tarih);
  return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 23, 59, 59, 999).getTime() : Number.NaN;
}

/**
 * Serinin `sonra`dan kesin büyük ilk zamanı; tekrar yoksa ya da seri bittiyse null. Her zaman çıpadan (baslangic)
 * hesaplanır, bir önceki zamandan değil: ay sonuna kırpılan gün sonraki aylarda kaymaz, program uzun süre kapalı
 * kalsa da seri aynı hizada sürer.
 */
export function sonraki(k: { baslangic: number; tekrar?: Tekrar; bitis?: Bitis }, sonra: number): number | null {
  const { baslangic, tekrar, bitis } = k;
  if (!tekrar || !Number.isFinite(baslangic) || !Number.isFinite(sonra)) return null;
  let zaman: number | undefined;
  /** Bulunan zaman serinin kaçıncısı (0'dan). */
  let sira = 0;
  if (tekrar.t === 'aralik') {
    const adim = tam(tekrar.dk) * DK;
    sira = sonra < baslangic ? 0 : Math.floor((sonra - baslangic) / adim) + 1;
    zaman = baslangic + sira * adim;
  } else {
    const cipa = new Date(baslangic);
    const ilkDonem = donem(tekrar, cipa, 0);
    const atlanan = ilkDonem.filter((x) => x < baslangic).length;
    const ilk = Math.max(0, donemTahmini(tekrar, cipa, new Date(Math.max(sonra, baslangic))) - 1);
    for (let p = ilk; p < ilk + 6 && zaman === undefined; p++) {
      const d = p === 0 ? ilkDonem : donem(tekrar, cipa, p);
      const i = d.findIndex((x) => x > sonra && x >= baslangic);
      if (i === -1) continue;
      zaman = d[i];
      sira = p * d.length + i - atlanan;
    }
  }
  if (zaman === undefined || !Number.isFinite(zaman)) return null;
  if (bitis && 'kez' in bitis && sira >= bitis.kez) return null;
  if (bitis && 'tarih' in bitis && zaman > gunSonu(bitis.tarih)) return null;
  return zaman;
}

/* ---------- Durum ---------- */

/** Uyarının beklendiği an: ertelendiyse o, değilse planlı zaman. */
export const siradaki = (h: Hatirlatici) => h.ertelendi ?? h.zaman;
export const vadesiGeldi = (h: Hatirlatici, simdi: number) => h.tamamlandi === undefined && siradaki(h) <= simdi;

const ONEM_SIRASI: Record<Onem, number> = { acil: 0, onemli: 1, normal: 2 };

/** Zamanı gelmiş olanlar: acil önce, sonra önemli; aynı önemde eskiden yeniye. */
export function vadesiGelenler(liste: Hatirlatici[], simdi: number): Hatirlatici[] {
  return liste.filter((h) => vadesiGeldi(h, simdi)).sort((a, b) => ONEM_SIRASI[a.onem] - ONEM_SIRASI[b.onem] || siradaki(a) - siradaki(b));
}

/**
 * Yeni kurulan ya da zamanı değiştirilen hatırlatıcının ilk uyarı zamanı. Tek seferlikte verilen zamandır.
 * Tekrarlıda başlangıçtan önce olmayan ve henüz geçmemiş ilk zamandır; seride ileride zaman kalmıyorsa null.
 */
export function ilkZaman(g: Pick<HatirlaticiGirdi, 'baslangic' | 'tekrar' | 'bitis'>, simdi: number): number | null {
  return g.tekrar ? sonraki(g, Math.max(simdi, g.baslangic - 1)) : g.baslangic;
}

/**
 * "Tamamla": tek seferlik tamamlanır; tekrarlı sıradaki zamana ilerler (zamanından önce tamamlanırsa o tekrar
 * atlanır), seri bittiyse tamamlanır. Erteleme her durumda kalkar.
 */
export function tamamla(h: Hatirlatici, simdi: number): Hatirlatici {
  const { ertelendi: _, ...g } = h;
  const s = sonraki(h, Math.max(simdi, h.zaman));
  return s === null ? { ...g, tamamlandi: simdi } : { ...g, zaman: s };
}

/* ---------- Metinler ---------- */

/** "Her ayın ilk cuması", "2 haftada bir Pazartesi, Çarşamba", "Her yıl 15 Mart"... Saat ayrıca yazılır. */
export function tekrarMetni(k: { baslangic: number; tekrar: Tekrar }): string {
  const { tekrar } = k;
  if (tekrar.t === 'aralik') {
    const dk = tam(tekrar.dk);
    if (dk % 60 !== 0) return dk === 1 ? 'Her dakika' : `${dk} dakikada bir`;
    return dk === 60 ? 'Her saat' : `${dk / 60} saatte bir`;
  }
  const her = tam(tekrar.her);
  if (tekrar.t === 'gun') return her === 1 ? 'Her gün' : `${her} günde bir`;
  if (tekrar.t === 'hafta') {
    const g = seciliGunler(tekrar, new Date(k.baslangic));
    const gunler = g.length === 7 ? 'her gün' : g.join() === '1,2,3,4,5' ? 'hafta içi her gün' : g.map((x) => GUN_ADLARI[x - 1]).join(', ');
    if (her > 1) return `${her} haftada bir ${gunler}`;
    return g.length === 7 || g.join() === '1,2,3,4,5' ? gunler[0]!.toUpperCase() + gunler.slice(1) : `Her ${gunler}`;
  }
  const yillik = her % 12 === 0;
  // Yıllık tekrarın ayı, serinin ilk zamanının ayıdır.
  const ay = new Date(sonraki({ baslangic: k.baslangic, tekrar }, k.baslangic - 1) ?? k.baslangic).getMonth();
  const kac = yillik ? (her === 12 ? 'Her yıl' : `${her / 12} yılda bir`) : her === 1 ? 'Her ayın' : `${her} ayda bir, ayın`;
  if (tekrar.t === 'ayGunu') {
    const gun = `${SIRA_ADLARI[tekrar.sira]} ${tekrar.gun === 'isgunu' ? 'iş günü' : GUN_IYELIK[tekrar.gun - 1]}`;
    return yillik ? `${kac} ${AY_ADLARI[ay]} ayının ${gun}` : `${kac} ${gun}`;
  }
  const gun = tam(tekrar.gun);
  if (!yillik) return `${kac} ${gun >= 31 ? 'son günü' : `${gun}. günü`}`;
  // 2028 artık yıldır: 29 Şubat "son gün" sayılmaz.
  return gun > aySonu(2028, ay) ? `${kac} ${AY_ADLARI[ay]} ayının son günü` : `${kac} ${gun} ${AY_ADLARI[ay]}`;
}

/* ---------- Tekrar seçicisi ---------- */

/** İki tekrar kuralı aynı mı: alanların ve haftanın günlerinin sırası önemsizdir. */
export function ayniTekrar(a: Tekrar | undefined, b: Tekrar | undefined): boolean {
  const anahtar = (t: Tekrar | undefined) =>
    t === undefined ? '' : JSON.stringify(Object.entries(t.t === 'hafta' ? { ...t, gunler: [...t.gunler].sort((x, y) => x - y) } : t).sort(([x], [y]) => (x < y ? -1 : 1)));
  return anahtar(a) === anahtar(b);
}

export interface TekrarSecenegi {
  /** Seçicide görünen yazı: tekrarMetni ("Her ayın son iş günü"). */
  ad: string;
  tekrar: Tekrar;
}

/**
 * Tekrar seçicisinin hazır seçenekleri, görünecekleri sırayla. Başlangıç gününden türetilir: haftanın günü, ayın günü
 * (ayın son günüyse "son gün"), ayın kaçıncı haftası (beşinciyse "son"). Liste her başlangıçta aynı uzunluktadır:
 * `tekrariTasi` seçeneği sırasıyla tanır.
 */
export function tekrarSecenekleri(baslangic: number): TekrarSecenegi[] {
  const t = new Date(baslangic);
  const hg = haftaGunu(t);
  const gun = t.getDate() === aySonu(t.getFullYear(), t.getMonth()) ? 31 : t.getDate();
  const kacinci = Math.ceil(t.getDate() / 7);
  const sira = (kacinci <= 4 ? kacinci : -1) as 1 | 2 | 3 | 4 | -1;
  const kurallar: Tekrar[] = [
    { t: 'gun', her: 1 },
    { t: 'hafta', her: 1, gunler: [1, 2, 3, 4, 5] },
    { t: 'hafta', her: 1, gunler: [hg] },
    { t: 'ay', her: 1, gun },
    { t: 'ayGunu', her: 1, sira, gun: hg },
    { t: 'ayGunu', her: 1, sira: 1, gun: 'isgunu' },
    { t: 'ayGunu', her: 1, sira: -1, gun: 'isgunu' },
    { t: 'ay', her: 12, gun },
  ];
  return kurallar.map((tekrar) => ({ ad: tekrarMetni({ baslangic, tekrar }), tekrar }));
}

/**
 * Başlangıç değişince, eski günden türetilmiş hazır tekrar yeni günü izler ("Her Perşembe" → "Her Cuma"); elle kurulmuş
 * tekrar ve günden bağımsız olanlar ("Her gün", "Her ayın son iş günü") olduğu gibi kalır.
 */
export function tekrariTasi(tekrar: Tekrar | undefined, eski: number, yeni: number): Tekrar | undefined {
  if (!tekrar) return tekrar;
  const i = tekrarSecenekleri(eski).findIndex((s) => ayniTekrar(s.tekrar, tekrar));
  return i === -1 ? tekrar : tekrarSecenekleri(yeni)[i]!.tekrar;
}

/* ---------- Hazır zamanlar ---------- */

export interface ZamanSecenegi {
  ad: string;
  zaman: number;
}

const gunSaat = (simdi: number, gunEk: number, saat: number) => {
  const t = new Date(simdi);
  return new Date(t.getFullYear(), t.getMonth(), t.getDate() + gunEk, saat).getTime();
};

/** Yarın 09:00 ve (yarın değilse) gelecek Pazartesi 09:00. */
function sonrakiGunler(simdi: number): ZamanSecenegi[] {
  const pazartesiye = 8 - haftaGunu(new Date(simdi));
  return [
    { ad: 'Yarın 09:00', zaman: gunSaat(simdi, 1, 9) },
    ...(pazartesiye > 1 ? [{ ad: 'Pazartesi 09:00', zaman: gunSaat(simdi, pazartesiye, 9) }] : []),
  ];
}

/** Erteleme seçenekleri; "Öğleden sonra" yalnızca saat 14:00'ten önce çıkar. */
export function ertelemeSecenekleri(simdi: number): ZamanSecenegi[] {
  const ogledenSonra = gunSaat(simdi, 0, 14);
  return [
    { ad: '5 dakika', zaman: simdi + 5 * DK },
    { ad: '15 dakika', zaman: simdi + 15 * DK },
    { ad: '1 saat', zaman: simdi + 60 * DK },
    ...(ogledenSonra > simdi ? [{ ad: 'Öğleden sonra 14:00', zaman: ogledenSonra }] : []),
    ...sonrakiGunler(simdi),
  ];
}

/** Hızlı eklemenin zaman düğmeleri; süreler tam dakikaya yuvarlanır. */
export function hazirZamanlar(simdi: number): ZamanSecenegi[] {
  const dakikaya = (t: number) => Math.round(t / DK) * DK;
  const aksam = gunSaat(simdi, 0, 17);
  return [
    { ad: '30 dk sonra', zaman: dakikaya(simdi + 30 * DK) },
    { ad: '1 saat sonra', zaman: dakikaya(simdi + 60 * DK) },
    ...(aksam > simdi ? [{ ad: 'Bugün 17:00', zaman: aksam }] : []),
    ...sonrakiGunler(simdi),
  ];
}
