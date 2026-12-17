import { describe, expect, it } from 'vitest';
import { gecerliBoyut, SOHBET_EN_KUCUK, SOHBET_VARSAYILAN, sohbetPenceresiYeri } from '../src/main/pencereBoyutu';

// 1920 × 1080 ekranın görev çubuğu dışındaki alanı; ikinci ekran solda, 1366 × 768 dizüstü; 1024 × 600 küçük ekran.
const GENIS = { x: 0, y: 0, width: 1920, height: 1040 };
const DIZUSTU = { x: -1366, y: 0, width: 1366, height: 728 };
const KUCUK = { x: 0, y: 0, width: 1024, height: 560 };

describe('sohbet penceresinin boyutu', () => {
  it('kayıt yoksa yatay varsayılanla, ekranın ortasında açılır', () => {
    const y = sohbetPenceresiYeri(undefined, GENIS);
    expect(y).toEqual({ x: 500, y: 220, width: SOHBET_VARSAYILAN.genislik, height: SOHBET_VARSAYILAN.yukseklik });
    expect(y.width).toBeGreaterThan(y.height);
    // 1366 × 768 dizüstüne de olduğu gibi sığar.
    expect(sohbetPenceresiYeri(undefined, DIZUSTU)).toMatchObject({ width: 920, height: 600 });
  });

  it('kullanıcının bıraktığı boyutla açılır', () => {
    expect(sohbetPenceresiYeri({ genislik: 900, yukseklik: 600 }, GENIS)).toMatchObject({ width: 900, height: 600 });
  });

  it('ekrana sığmayan boyut, pencerenin açıldığı ekrana göre küçülür ve ekranın içinde kalır', () => {
    const y = sohbetPenceresiYeri({ genislik: 1800, yukseklik: 1000 }, DIZUSTU);
    expect(y).toEqual({ x: -1342, y: 24, width: 1318, height: 680 });
    // Varsayılan da küçük ekrana sığdırılır.
    expect(sohbetPenceresiYeri(undefined, KUCUK)).toMatchObject({ width: 920, height: 512 });
  });

  it('en küçük boyuttan aşağı inmez', () => {
    expect(sohbetPenceresiYeri({ genislik: 100, yukseklik: 50 }, GENIS)).toMatchObject({ width: SOHBET_EN_KUCUK.genislik, height: SOHBET_EN_KUCUK.yukseklik });
  });

  it('ayar dosyasındaki bozuk değer yok sayılır', () => {
    for (const v of [null, 'büyük', { genislik: '900', yukseklik: 600 }, { genislik: Number.NaN, yukseklik: 600 }, { genislik: -5, yukseklik: 600 }, { genislik: 900 }])
      expect(gecerliBoyut(v)).toBeNull();
    expect(gecerliBoyut({ genislik: 600.4, yukseklik: 700.6 })).toEqual({ genislik: 600, yukseklik: 701 });
  });
});
