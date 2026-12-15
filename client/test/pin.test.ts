import { describe, expect, it } from 'vitest';
import { pinDogru, pinOzeti, pinUygunsuz } from '../src/main/pin';

describe('PIN', () => {
  it('özet doğru PIN ile eşleşir, yanlışla eşleşmez, PIN özette açık durmaz', () => {
    const o = pinOzeti('7392');
    expect(pinDogru('7392', o)).toBe(true);
    expect(pinDogru('7393', o)).toBe(false);
    expect(pinDogru('', o)).toBe(false);
    expect(JSON.stringify(o)).not.toContain('7392');
    expect(pinOzeti('7392').ozet).not.toBe(o.ozet); // tuzlu
  });

  it('kolay tahmin edilen PIN reddedilir', () => {
    for (const p of ['1111', '1234', '4321', '7890', '0987', '12a4', '123', '12345']) expect(pinUygunsuz(p)).not.toBeNull();
    for (const p of ['7392', '1357', '2580', '1122']) expect(pinUygunsuz(p)).toBeNull();
  });
});

describe('pinDene', () => {
  it('yanlışlar kalıcı sayılır, doğru PIN sayacı sıfırlar, 5. yanlışta kaldırılır', async () => {
    const { pinDene, PIN_HAK } = await import('../src/main/pin');
    const d = { pin: pinOzeti('7392'), pin_hata: 0 };
    expect(pinDene(d, '0000')).toEqual({ ok: false, kalan: PIN_HAK - 1, kaldir: false, kaydet: true });
    expect(pinDene(d, '7392')).toEqual({ ok: true, kaydet: true });
    expect(d.pin_hata).toBe(0);
    expect(pinDene(d, 'abcd')).toMatchObject({ ok: false, kalan: PIN_HAK, kaydet: false }); // hak yemez
    for (let n = 1; n < PIN_HAK; n++) pinDene(d, '0000');
    expect(pinDene(d, '0000')).toMatchObject({ ok: false, kalan: 0, kaldir: true });
    expect(pinDene({}, '7392')).toMatchObject({ ok: false, kaldir: true });
  });
});
