import { describe, expect, it } from 'vitest';
import type { ListeKisi } from '@sydv/shared';
import { KisiDeposu } from '../src/main/kisiDeposu';

const z = (dk: number) => new Date(Date.UTC(2026, 0, 1, 10, dk)).toISOString();
const mesaj = { mesaj_id: 'a', yon: 'giden' as const, zaman: z(1), durum: 'gonderildi' as const, metin: 'Rapor hazır' };

describe('listedeki satır', () => {
  it('grupta ifadeyi bırakanın adı bilinmiyorsa kişi istenir, öğrenilince satıra yazılır', () => {
    const d = new KisiDeposu();
    d.ozetAyarla(-3, { mesaj, ifade: { mesaj, kim: '7', ifade: '👍' } });
    d.ozetAyarla(5, { mesaj, ifade: { mesaj, kim: 'karsi', ifade: '👍' } });
    d.ozetAyarla(6, { mesaj, ifade: { mesaj, kim: 'ben', ifade: '🙏' } });
    expect(d.liste().ozetler[-3]!.metin).toBe('Bir üye 👍 bıraktı: Rapor hazır');
    expect(d.adsizlar()).toEqual([7]);
    d.ayarla({ id: 7, ad: 'Elif' } as ListeKisi);
    expect(d.liste().ozetler[-3]).toEqual({ metin: 'Elif 👍 bıraktı: Rapor hazır', zaman: z(1), giden: false });
    expect(d.adsizlar()).toEqual([]);
    expect(d.liste().ozetler[6]!.metin).toBe('Siz 🙏 bıraktınız: Rapor hazır');
  });
});
