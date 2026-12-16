/**
 * Görev çubuğu simgesinin üstündeki okunmamış sayısı ve tepsi simgesindeki nokta. Resimler burada piksel piksel
 * çizilir: programla ayrı resim dosyası dağıtılmaz, pencere sürecine de sorulmaz (Köprü kilitliyken de çizilir).
 * Biçim Electron'un `nativeImage.createFromBitmap` beklediğidir: piksel başına B, G, R, A; renk alfayla çarpılmıştır.
 */

type Renk = readonly [r: number, g: number, b: number];
/** stil.css'teki --kirmizi. */
const KIRMIZI: Renk = [0xdc, 0x26, 0x26];
const BEYAZ: Renk = [0xff, 0xff, 0xff];

export const ROZET_BOYU = 32;

/** 5×7 rakamlar: her satır 5 bit, en soldaki nokta en yüksek bit. */
const RAKAM: Record<string, readonly number[]> = {
  '1': [0b00100, 0b01100, 0b00100, 0b00100, 0b00100, 0b00100, 0b01110],
  '2': [0b01110, 0b10001, 0b00001, 0b00010, 0b00100, 0b01000, 0b11111],
  '3': [0b11110, 0b00001, 0b00001, 0b01110, 0b00001, 0b00001, 0b11110],
  '4': [0b00010, 0b00110, 0b01010, 0b10010, 0b11111, 0b00010, 0b00010],
  '5': [0b11111, 0b10000, 0b11110, 0b00001, 0b00001, 0b10001, 0b01110],
  '6': [0b00110, 0b01000, 0b10000, 0b11110, 0b10001, 0b10001, 0b01110],
  '7': [0b11111, 0b00001, 0b00010, 0b00100, 0b01000, 0b01000, 0b01000],
  '8': [0b01110, 0b10001, 0b10001, 0b01110, 0b10001, 0b10001, 0b01110],
  '9': [0b01110, 0b10001, 0b10001, 0b01111, 0b00001, 0b00010, 0b01100],
  '+': [0b00000, 0b00100, 0b00100, 0b11111, 0b00100, 0b00100, 0b00000],
};

/** Pikseli `alfa` oranında verilen renge boyar; alttaki resim (rengi alfayla çarpılmış) kalan oranda görünür. */
function boya(b: Buffer, i: number, [kr, kg, km]: Renk, alfa: number) {
  b[i] = Math.round(km * alfa + b[i]! * (1 - alfa));
  b[i + 1] = Math.round(kg * alfa + b[i + 1]! * (1 - alfa));
  b[i + 2] = Math.round(kr * alfa + b[i + 2]! * (1 - alfa));
  b[i + 3] = Math.round(255 * alfa + b[i + 3]! * (1 - alfa));
}

/** Kenarı yumuşatılmış dolu daire; resmin dışında kalan kısmı çizilmez. */
function daire(b: Buffer, en: number, mx: number, my: number, r: number, renk: Renk) {
  const boy = b.length / 4 / en;
  for (let y = Math.max(0, Math.floor(my - r - 1)); y < Math.min(boy, Math.ceil(my + r + 1)); y++)
    for (let x = Math.max(0, Math.floor(mx - r - 1)); x < Math.min(en, Math.ceil(mx + r + 1)); x++) {
      // Pikselin ortasının merkeze uzaklığı: çemberin üstündeki pikseller kısmen boyanır.
      const alfa = Math.min(1, Math.max(0, r + 0.5 - Math.hypot(x + 0.5 - mx, y + 0.5 - my)));
      if (alfa > 0) boya(b, (y * en + x) * 4, renk, alfa);
    }
}

/** Rozette yazan: 9'a kadar sayının kendisi, fazlası "9+". */
export const rozetYazisi = (n: number) => (n > 9 ? '9+' : String(Math.max(1, Math.floor(n))));

/**
 * `n` okunmamış mesaj için 32×32 rozet: beyaz halkalı kırmızı daire, içinde beyaz sayı. Görev çubuğu bunu simgenin
 * sağ altına küçülterek koyar; her nokta 2×2 piksel çizilir ki 16 piksele inince rakam 5×7 piksel kalsın.
 */
export function sayiRozeti(n: number): Buffer {
  const b = Buffer.alloc(ROZET_BOYU * ROZET_BOYU * 4);
  const orta = ROZET_BOYU / 2;
  daire(b, ROZET_BOYU, orta, orta, orta, BEYAZ);
  daire(b, ROZET_BOYU, orta, orta, orta - 2, KIRMIZI);
  const yazi = rozetYazisi(n);
  const nokta = 2;
  const yaziEni = yazi.length * 5 * nokta + (yazi.length - 1) * nokta;
  const ust = (ROZET_BOYU - 7 * nokta) / 2;
  let sol = (ROZET_BOYU - yaziEni) / 2;
  for (const harf of yazi) {
    RAKAM[harf]!.forEach((satir, sy) => {
      for (let sx = 0; sx < 5; sx++) {
        if (!(satir & (0b10000 >> sx))) continue;
        for (let dy = 0; dy < nokta; dy++)
          for (let dx = 0; dx < nokta; dx++) boya(b, ((ust + sy * nokta + dy) * ROZET_BOYU + sol + sx * nokta + dx) * 4, BEYAZ, 1);
      }
    });
    sol += 6 * nokta;
  }
  return b;
}

/**
 * Kare simgenin sağ üstüne beyaz halkalı kırmızı nokta koyar (tepsi: okunmamış mesaj var). Verilen resim değişmez.
 * `en`: resmin piksel olarak kenarı.
 */
export function noktaEkle(resim: Buffer, en: number): Buffer {
  const b = Buffer.from(resim);
  const r = (en * 7) / 32;
  daire(b, en, en - r, r, r, BEYAZ);
  daire(b, en, en - r, r, r - en / 16, KIRMIZI);
  return b;
}
