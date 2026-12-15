import type { Duyuru, DuyuruDegisimi } from '@sydv/shared';

/**
 * Yeniden bağlanınca duyuru listesi en çok bu kadar bekleyip istenir: sunucu yeniden başladığında bütün programlar
 * listeyi aynı anda istemesin.
 */
export const DUYURU_GECIKME_UST = 10_000;

/** Listedeki okunmamış duyuruların kimlikleri. */
export const okunmamisDuyurular = (liste: Duyuru[]): ReadonlySet<number> => new Set(liste.filter((d) => !d.okundu).map((d) => d.id));

/** Duyuru olayını okunmamışlara uygular; değişen bir şey yoksa aynı kümeyi döndürür (pencere boşuna yeniden çizilmesin). */
export function okunmamisUygula(onceki: ReadonlySet<number>, d: DuyuruDegisimi): ReadonlySet<number> {
  const eklenir = d.okunmamis !== undefined && !onceki.has(d.okunmamis);
  const cikar = d.okunan?.some((id) => onceki.has(id)) ?? false;
  if (!eklenir && !cikar) return onceki;
  const yeni = new Set(onceki);
  for (const id of d.okunan ?? []) yeni.delete(id);
  if (d.okunmamis !== undefined) yeni.add(d.okunmamis);
  return yeni;
}

export interface TekUcus {
  /** İşi çalıştırır; sürüyorsa bitince bir kez daha çalıştırır. Dönen söz, son çalışma bitince çözülür. */
  (): Promise<void>;
  /** İş sürüyorsa bitince bir kez daha çalıştırır; sürmüyorsa bir şey yapmaz. */
  suruyorsaYine(): void;
}

/**
 * Aynı anda tek istek. Sürerken yeniden istenirse yeni istek açılmaz, süren bitince bir kez daha çalışır: eski bir yanıt
 * yenisinin üstüne yazmaz, istek yoldayken gelen değişiklik de kaçmaz.
 */
export function tekUcus(is: () => Promise<void>): TekUcus {
  let suren: Promise<void> | null = null;
  let yine = false;
  const calistir = (): Promise<void> => {
    if (suren) {
      yine = true;
      return suren;
    }
    suren = (async () => {
      try {
        do {
          yine = false;
          await is();
        } while (yine);
      } finally {
        suren = null;
      }
    })();
    return suren;
  };
  calistir.suruyorsaYine = () => {
    if (suren) yine = true;
  };
  return calistir;
}
