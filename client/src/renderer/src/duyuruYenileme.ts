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
