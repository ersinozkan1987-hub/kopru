import { describe, expect, it } from 'vitest';
import { noktaEkle, ROZET_BOYU, rozetYazisi, sayiRozeti } from '../src/main/rozet';

/** (x, y) pikseli: [R, G, B, A]. Resim B, G, R, A sırasıyla saklanır. */
const piksel = (b: Buffer, en: number, x: number, y: number) => {
  const i = (y * en + x) * 4;
  return [b[i + 2], b[i + 1], b[i], b[i + 3]];
};
const KIRMIZI = [0xdc, 0x26, 0x26, 255];
const BEYAZ = [255, 255, 255, 255];
const BOS = [0, 0, 0, 0];

/** Rozetteki beyaz (yazı) pikseller, halkanın içinde kalan karede; satır satır '#' ve '.' ile. */
const yazi = (b: Buffer) =>
  Array.from({ length: 14 }, (_, y) =>
    Array.from({ length: 22 }, (_, x) => (piksel(b, ROZET_BOYU, 5 + x, 9 + y).join() === BEYAZ.join() ? '#' : '.')).join(''),
  );

describe('görev çubuğu rozeti', () => {
  it('9’a kadar sayının kendisini, fazlasında 9+ yazar', () => {
    expect([1, 3, 9, 10, 250].map(rozetYazisi)).toEqual(['1', '3', '9', '9+', '9+']);
  });

  it('32×32, köşeleri saydam, beyaz halkalı kırmızı daire çizer', () => {
    const b = sayiRozeti(1);
    expect(b.length).toBe(ROZET_BOYU * ROZET_BOYU * 4);
    for (const [x, y] of [[0, 0], [31, 0], [0, 31], [31, 31]] as const) expect(piksel(b, ROZET_BOYU, x, y)).toEqual(BOS);
    // Dairenin kenarı beyaz halka (en dış piksel yumuşatılır), içi kırmızı.
    expect(piksel(b, ROZET_BOYU, 1, 16)).toEqual(BEYAZ);
    expect(piksel(b, ROZET_BOYU, 4, 16)).toEqual(KIRMIZI);
    expect(piksel(b, ROZET_BOYU, 16, 28)).toEqual(KIRMIZI);
  });

  it('rakamı ortaya, her noktası 2×2 piksel olacak şekilde beyaz yazar', () => {
    // "1": 5×7 noktalık rakam, 10×14 piksel; 22 piksellik alanın ortasında (6 piksel içeride).
    expect(yazi(sayiRozeti(1))).toEqual([
      '..........##..........',
      '..........##..........',
      '........####..........',
      '........####..........',
      '..........##..........',
      '..........##..........',
      '..........##..........',
      '..........##..........',
      '..........##..........',
      '..........##..........',
      '..........##..........',
      '..........##..........',
      '........######........',
      '........######........',
    ]);
  });

  it('9+ iki işareti yan yana sığdırır; her sayının resmi farklıdır', () => {
    const satirlar = yazi(sayiRozeti(12));
    // Soldaki 10 piksel "9", 2 piksel boşluk, sağdaki 10 piksel "+"; orta satırda 9'un karnı ve artının yatay kolu.
    expect(satirlar[6]).toBe('..########..##########');
    expect(satirlar[2]).toBe('##......##......##....');
    expect(satirlar.every((s) => s.slice(10, 12) === '..')).toBe(true);
    const resimler = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => sayiRozeti(n).toString('hex'));
    expect(new Set(resimler).size).toBe(10);
    expect(sayiRozeti(10).equals(sayiRozeti(99))).toBe(true);
  });
});

describe('tepsi simgesindeki nokta', () => {
  it('sağ üste beyaz halkalı kırmızı nokta koyar; simgenin kalanına ve verilen resme dokunmaz', () => {
    const en = 32;
    const simge = Buffer.alloc(en * en * 4, 0x40);
    const kopya = Buffer.from(simge);
    const b = noktaEkle(simge, en);
    expect(simge.equals(kopya)).toBe(true);
    // Noktanın ortası (25, 7): kırmızı; kenarı beyaz halka.
    expect(piksel(b, en, 25, 7)).toEqual(KIRMIZI);
    expect(piksel(b, en, 30, 7)).toEqual(BEYAZ);
    // Sol alt yarı olduğu gibi kalır.
    for (const [x, y] of [[0, 0], [8, 20], [16, 31], [31, 31]] as const) expect(piksel(b, en, x, y)).toEqual([0x40, 0x40, 0x40, 0x40]);
  });
});
