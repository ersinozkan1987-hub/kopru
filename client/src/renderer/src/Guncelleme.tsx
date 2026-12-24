import { useEffect, useState } from 'react';
import type { GuncellemeDurumu } from '../../ortak';
import { api } from './api';
import { Logo } from './Ikon';

/**
 * Açılışta güncelleme denetimi / indirme / kurulum ekranı. Güncelleme indirilemezse ya da kurulamazsa bu ekran
 * beklemez: program eski sürümle açılır, durumu ana penceredeki şerit söyler (Ana.tsx → YeniSurumSeridi).
 */
export function Guncelleme() {
  const [d, setD] = useState<GuncellemeDurumu | null>(null);
  useEffect(() => {
    void api.guncellemeDurumu().then((d) => setD((v) => v ?? d));
    return api.olay((o) => {
      if (o.t === 'guncelleme') {
        const { t: _, ...durum } = o;
        setD(durum);
      }
    });
  }, []);

  return (
    <div className="ortali-ekran" style={{ justifyContent: 'center' }}>
      <Logo boyut={64} />
      <h2 style={{ margin: 0, fontSize: 20 }}>Köprü</h2>
      {(!d || d.durum === 'denetleniyor') && (
        <>
          <div className="donen" aria-hidden="true" />
          <p className="not">Güncelleme denetleniyor…</p>
        </>
      )}
      {d?.durum === 'indiriliyor' && (
        <>
          <p style={{ margin: 0 }}>Yeni sürüm ({d.surum}) indiriliyor</p>
          <div className="ilerleme" role="progressbar" aria-valuenow={d.yuzde} aria-valuemin={0} aria-valuemax={100}>
            <div style={{ width: `${d.yuzde}%` }} />
          </div>
          <p className="not">%{d.yuzde} · Program güncellendikten sonra kendiliğinden açılacak.</p>
        </>
      )}
      {d?.durum === 'kuruluyor' && (
        <>
          <div className="donen" aria-hidden="true" />
          <p style={{ margin: 0 }}>{d.surum} sürümü kuruluyor, program yeniden açılacak…</p>
        </>
      )}
    </div>
  );
}
