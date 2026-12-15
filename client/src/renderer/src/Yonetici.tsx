import { useCallback, useEffect, useState } from 'react';
import type { YoneticiOzeti, YoneticiVakif, YonetimOzeti } from '@sydv/shared';
import { api, hataMetni } from './api';
import { Ikon } from './Ikon';
import { vakifYazi } from './Uyelik';
import { Yonetim } from './Yonetim';
import { useEsc, PanelBasligi, HataKutusu } from './ortak';

/**
 * Köprü yönetimi (yalnızca yönetici): vakıfları arar, birini seçince o vakfın yönetim panelini açar
 * (müdür belirleme, müdür daveti, başvurular). Listede önce yöneticinin karar vereceği vakıflar gelir.
 */
export function Yonetici({ kapat, degisti }: { kapat: () => void; degisti: () => void }) {
  const [q, setQ] = useState('');
  const [liste, setListe] = useState<YoneticiOzeti | null>(null);
  const [secili, setSecili] = useState<YonetimOzeti | null>(null);
  const [hata, setHata] = useState('');

  const yukle = useCallback(
    () =>
      api
        .yoneticiVakiflar(q.trim())
        .then((l) => (setListe(l), setHata('')))
        .catch((e) => setHata(hataMetni(e))),
    [q],
  );
  useEffect(() => {
    const z = setTimeout(() => void yukle(), 200);
    return () => clearTimeout(z);
  }, [yukle]);
  // Yeni başvuru ya da katılım: liste ve açık vakıf tazelenir.
  const seciliId = secili?.vakif.id;
  useEffect(
    () =>
      api.olay((o) => {
        if (o.t !== 'yonetim') return;
        void yukle();
        if (seciliId !== undefined) void api.yonetim(seciliId).then(setSecili, () => {});
      }),
    [yukle, seciliId],
  );

  const ac = (id: number) =>
    api
      .yonetim(id)
      .then(setSecili)
      .catch((e) => setHata(hataMetni(e)));

  useEsc(kapat, !secili);

  if (secili)
    return (
      <Yonetim
        ozet={secili}
        vakifId={secili.vakif.id}
        yenile={() => api.yonetim(secili.vakif.id).then(setSecili)}
        kapat={() => (setSecili(null), void yukle(), degisti())}
      />
    );

  return (
    <div className="perde alt" onClick={kapat}>
      <div className="panel yonetim" role="dialog" aria-label="Köprü yönetimi" onClick={(e) => e.stopPropagation()}>
        <PanelBasligi ikon="kalkan" baslik="Köprü yönetimi" altBaslik="Vakıflar, müdürler, başvurular" kapat={kapat} />

        <label className="arama-alani cerceveli">
          <Ikon ad="ara" />
          <span className="gizli-etiket">Vakıf ara</span>
          <input placeholder="Vakıf, ilçe ya da il yazın" value={q} onChange={(e) => setQ(e.target.value)} autoFocus />
        </label>
        {hata && <HataKutusu metin={hata} />}

        <div className="yonetim-govde">
          {liste && liste.bekleyen > 0 && !q.trim() && (
            <p className="not">
              <b>{liste.bekleyen} başvuru</b> sizin kararınızı bekliyor (müdürlük başvuruları ve müdürü olmayan vakıflar); bu vakıflar listenin
              başında.
            </p>
          )}
          {liste?.vakiflar.length === 0 && <p className="not">Bu adla vakıf yok. İlçe ya da il adıyla arayın.</p>}
          {liste && !q.trim() && (
            <p className="not">Köprü’de üyesi ya da başvurusu olan vakıflar listelenir. Başka bir vakıf için adını, ilçesini ya da ilini arayın.</p>
          )}
          {liste?.vakiflar.map((v) => (
            <VakifSatiri key={v.id} v={v} ac={() => void ac(v.id)} />
          ))}
        </div>
      </div>
    </div>
  );
}

function VakifSatiri({ v, ac }: { v: YoneticiVakif; ac: () => void }) {
  return (
    <button className="satir uye-satir vakif-satir" onClick={ac}>
      <div className="satir-orta">
        <div className="satir-ad">{vakifYazi(v)}</div>
        <div className="alt-yazi">{[v.ilce, v.il, `${v.uye} üye`].join(' · ')}</div>
      </div>
      {v.bekleyen > 0 && <span className="rozet">{v.bekleyen}</span>}
      <span className={`etiket${v.mudur === 0 ? ' uyari' : ''}`}>{v.mudur === 0 ? 'Müdür yok' : 'Müdür var'}</span>
      <Ikon ad="sag" boyut={15} />
    </button>
  );
}
