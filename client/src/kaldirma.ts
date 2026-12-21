import { DERECE, ilMerkeziMi, ONAYCI_GUN, SABLON_ADI, sablonu, SORUMLU_ADI, YETKISIZ, yetkiDerecesi, type Cihazim, type Vakif, type Yetki } from '@sydv/shared';

const GUN_MS = 24 * 60 * 60 * 1000;

/**
 * Hesabın bu bilgisayardan kaldırılmasının sonuçları. "Hesabımı bu bilgisayardan kaldır" ve "PIN'imi unuttum"
 * pencereleri bunu yazar. Sunucudaki kuralların karşılığıdır: kimlik.ts → onayVerebilir, uyelik.ts → YONETICI_KARARI,
 * basvuruOnayla / davetleKatil → yetkiDusur.
 */
export interface KaldirmaBilgisi {
  /** Hesabın öteki bilgisayarları sorulamadı (bağlantı yok): sonuçlar "başka bilgisayarınızda Köprü açık değilse" diye yazılır. */
  bilinmiyor: boolean;
  /** Yeni girişi onaylayabilen öteki bilgisayarın adı; yazışmalar ve hatırlatıcılar onay sırasında oradan gelir. */
  onayci: string | null;
  /**
   * Hesabın açık olduğu son bilgisayar bu: kaldırılınca yazışmalar hiçbir yerden geri gelmez, hesaba yazılan mesajlar
   * gönderenin bilgisayarında bekler (bkz. ALICI_BEKLEME_GUN). Öteki bilgisayarlar sorulamadıysa false.
   */
  son: boolean;
  /** Onaylayan bilgisayar yoksa yeni girişe kim karar verir. sunucu: kurucu; ona Köprü'de kimse karar veremez. */
  karar: 'mudur' | 'yonetim' | 'sunucu';
  /**
   * Onaylayan bilgisayar yoksa yeni bilgisayara geçmeyen yetkinin adı (ör. "Genel yönetici", "Vakıf sorumlusu"); yoksa
   * null.
   */
  yetki: string | null;
}

/**
 * Hesap bilgisinden gerekenler (bkz. ortak.ts → Ben): `yetki` yürürlükteki yetkidir, il merkezi müdürünün il
 * sorumluluğu dahil; yetkiden önceki sürümün sakladığı profilde yoktur.
 */
export interface KaldiranHesap {
  mudur: boolean;
  vakif_sorumlusu?: boolean;
  yetki?: Yetki;
  vakif: Pick<Vakif, 'ad' | 'il'>;
}

const ayniYetki = (a: Yetki, b: Yetki) =>
  a.kurucu === b.kurucu &&
  a.duyuru === b.duyuru &&
  a.uyelik === b.uyelik &&
  (a.iller === null) === (b.iller === null) &&
  [...(a.iller ?? [])].sort().join('\n') === [...(b.iller ?? [])].sort().join('\n');

/**
 * `cihazlar`: hesabın açık bilgisayarları (sunucudan; sorulamadıysa null). Onaylayabilen bilgisayar şu an bağlı ya da
 * son ONAYCI_GUN içinde görülmüş olandır; birden çoksa Köprü'nün en son kullanıldığı.
 *
 * Onaylayan bilgisayar yoksa yeni giriş başvuru olur. Müdür, vakıf sorumlusu ya da yönetici olan hesabın başvurusuna
 * Köprü yönetimi (derecesi daha yüksek olan) karar verir; kurucununkine yalnızca sunucudaki komut. Onaylanınca atanmış
 * yönetici yetkisi (kuruculuk dahil) ve vakıf sorumluluğu düşer: T.C. doğrulanamadığı için yetki yeni bilgisayara taşınmaz. İl merkezi müdürünün il
 * sorumluluğu müdürlükle geldiği için yetki sayılmaz.
 */
export function kaldirmaBilgisi(ben: KaldiranHesap | null, cihazlar: Cihazim[] | null, simdi = Date.now()): KaldirmaBilgisi {
  const sinir = simdi - ONAYCI_GUN * GUN_MS;
  const digerleri = (cihazlar ?? []).filter((c) => !c.bu);
  const onayci =
    digerleri
      .filter((c) => c.bagli || (c.son_gorulme !== null && Date.parse(c.son_gorulme) > sinir))
      .sort((a, b) => Number(b.etkin) - Number(a.etkin) || (b.son_gorulme ?? '').localeCompare(a.son_gorulme ?? ''))[0]?.ad ?? null;
  const simdiki = ben?.yetki ?? YETKISIZ;
  const derece = Math.max(yetkiDerecesi(simdiki), ben?.mudur || ben?.vakif_sorumlusu ? DERECE.mudur : DERECE.uye);
  const karar = derece >= DERECE.kurucu ? 'sunucu' : derece >= DERECE.mudur ? 'yonetim' : 'mudur';
  let yetki: string | null = null;
  if (ben && !onayci) {
    const kalan: Yetki = ben.mudur && ilMerkeziMi(ben.vakif) ? { kurucu: false, duyuru: true, uyelik: true, iller: [ben.vakif.il] } : YETKISIZ;
    const s = sablonu(simdiki);
    if (s && !ayniYetki(simdiki, kalan)) yetki = SABLON_ADI[s];
    // Vakıf sorumluluğu da hesap yeni bilgisayara geçerken düşer (müdür olan kişide yoktur).
    else if (ben.vakif_sorumlusu && !ben.mudur) yetki = SORUMLU_ADI;
  }
  return { bilinmiyor: cihazlar === null, onayci, son: cihazlar !== null && digerleri.length === 0, karar, yetki };
}
