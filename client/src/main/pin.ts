import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';

/** Yanlış PIN hakkı: dolunca bu bilgisayardaki kullanıcı kaldırılır. */
export const PIN_HAK = 5;

export interface PinOzeti {
  tuz: string;
  ozet: string;
}

const turet = (pin: string, tuz: Buffer) => scryptSync(pin, tuz, 32, { N: 1 << 15, r: 8, p: 1, maxmem: 64 * 1024 * 1024 });

/** PIN açık saklanmaz; yalnızca tuzlu scrypt özeti tutulur. */
export function pinOzeti(pin: string): PinOzeti {
  const tuz = randomBytes(16);
  return { tuz: tuz.toString('base64'), ozet: turet(pin, tuz).toString('base64') };
}

export function pinDogru(pin: string, o: PinOzeti): boolean {
  if (!/^\d{4}$/.test(pin)) return false;
  return timingSafeEqual(turet(pin, Buffer.from(o.tuz, 'base64')), Buffer.from(o.ozet, 'base64'));
}

/** Tahmin edilmesi kolay PIN'leri reddeder; uygunsa null. */
export function pinUygunsuz(pin: string): string | null {
  if (!/^\d{4}$/.test(pin)) return 'PIN 4 rakamdan oluşmalı';
  if (/^(\d)\1{3}$/.test(pin)) return 'PIN dört aynı rakam olamaz';
  const r = [...pin].map(Number);
  const artan = r.every((x, i) => i === 0 || x === (r[i - 1]! + 1) % 10);
  const azalan = r.every((x, i) => i === 0 || x === (r[i - 1]! + 9) % 10);
  if (artan || azalan) return 'PIN ardışık rakamlar olamaz (ör. 1234)';
  return null;
}

/** Kimlikte PIN'le ilgili alanlar (depo.ts → Kimlik). */
export interface PinDurumu {
  pin?: PinOzeti;
  pin_hata?: number;
}

/**
 * PIN denemesi; `d` yerinde güncellenir. Yanlış deneme sayısı kalıcıdır (programı kapatıp açmak
 * sıfırlamaz); PIN_HAK'ıncı yanlışta `kaldir` döner. `kaydet`: kimlik diske yazılmalı.
 * 4 rakam olmayan giriş hak yemez.
 */
export function pinDene(
  d: PinDurumu,
  pin: string,
): { ok: true; kaydet: boolean } | { ok: false; kalan: number; kaldir: boolean; kaydet: boolean } {
  if (!d.pin) return { ok: false, kalan: 0, kaldir: true, kaydet: false };
  if (!/^\d{4}$/.test(pin)) return { ok: false, kalan: PIN_HAK - (d.pin_hata ?? 0), kaldir: false, kaydet: false };
  if (pinDogru(pin, d.pin)) {
    const kaydet = !!d.pin_hata;
    d.pin_hata = 0;
    return { ok: true, kaydet };
  }
  d.pin_hata = (d.pin_hata ?? 0) + 1;
  if (d.pin_hata >= PIN_HAK) return { ok: false, kalan: 0, kaldir: true, kaydet: false };
  return { ok: false, kalan: PIN_HAK - d.pin_hata, kaldir: false, kaydet: true };
}
