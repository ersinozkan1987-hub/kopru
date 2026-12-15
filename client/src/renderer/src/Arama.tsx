import { useEffect, useRef, useState } from 'react';
import { type AramaSonucu, type ListeKisi, type UnvanGrubu } from '@sydv/shared';
import type { SohbetOzeti } from '../../ortak';
import { api, hataMetni } from './api';
import { Ikon } from './Ikon';
import { HepsineYaz } from './Grup';
import { Grup, KisiSatiri } from './KisiListesi';
import type { Islem } from './Ana';
import { sydv, useDakika } from './ortak';

export function Arama({
  q,
  islem,
  benId,
  ozetler,
  sohbetler,
}: {
  q: string;
  islem: Islem;
  benId: number;
  ozetler: Record<number, SohbetOzeti>;
  sohbetler: number[];
}) {
  const [sonuc, setSonuc] = useState<AramaSonucu | null>(null);
  const [vakif, setVakif] = useState<{ id: number; ad: string; il: string } | null>(null);
  const [personel, setPersonel] = useState<UnvanGrubu[] | null>(null);
  const [hata, setHata] = useState('');
  const sira = useRef(0);
  // Satırlardaki göreli zamanlar (son görülme) dakikada bir yenilenir.
  useDakika();

  useEffect(() => {
    setVakif(null);
    const n = ++sira.current;
    const t = setTimeout(() => {
      api
        .ara(q.trim())
        .then((s) => n === sira.current && (setSonuc(s), setHata('')))
        .catch((e) => n === sira.current && setHata(hataMetni(e)));
    }, 250);
    return () => clearTimeout(t);
  }, [q]);

  useEffect(() => {
    if (!vakif) return setPersonel(null);
    // Başka vakfa geçildiyse geç gelen yanıt yeni vakfın başlığı altında gösterilmez.
    let gecerli = true;
    api.vakifPersonel(vakif.id).then(
      (p) => gecerli && (setPersonel(p), setHata('')),
      (e) => gecerli && setHata(hataMetni(e)),
    );
    return () => {
      gecerli = false;
    };
  }, [vakif]);

  // Kişi bilgisi değişince (favori, engel, durum) görünüm yenilenir.
  useEffect(
    () =>
      api.olay((o) => {
        if (o.t !== 'kisiler') return;
        const harita = new Map(o.kisiler.map((k) => [k.id, k]));
        const tazele = (k: ListeKisi): ListeKisi => harita.get(k.id) ?? k;
        setSonuc((s) => s && { ...s, kisiler: s.kisiler.map(tazele) });
        setPersonel((p) => p && p.map((g) => ({ ...g, kisiler: g.kisiler.map(tazele) })));
      }),
    [],
  );

  if (hata) return <div className="bos">{hata}</div>;

  if (vakif) {
    const toplam = personel?.reduce((t, g) => t + g.kisiler.length, 0) ?? 0;
    return (
      <>
        <div className="baslik-satir">
          <button className="ikon-dugme dolgu" aria-label="Arama sonuçlarına dön" onClick={() => setVakif(null)}>
            <Ikon ad="geri" />
          </button>
          <div>
            <b>{sydv(vakif.ad)}</b>
            <span className="alt-yazi">{`${vakif.il}${personel ? ` · ${toplam} kişi` : ''}`}</span>
          </div>
        </div>
        {!personel ? (
          <div className="bos">
            <div className="donen" />
          </div>
        ) : personel.length === 0 ? (
          <div className="bos">Bu vakıftan henüz programa giriş yapan yok.</div>
        ) : (
          personel.map((g) => (
            <Grup
              key={g.unvan}
              baslik={g.unvan}
              sayi={g.kisiler.length}
              ek={<HepsineYaz vakif={sydv(vakif.ad)} unvan={g.unvan} kisiler={g.kisiler} benId={benId} />}
            >
              {g.kisiler.map((k) => (
                <KisiSatiri key={k.id} kisi={k} islem={islem} kendisi={k.id === benId} ozet={ozetler[k.id]} sohbetVar={sohbetler.includes(k.id)} />
              ))}
            </Grup>
          ))
        )}
      </>
    );
  }

  if (!sonuc)
    return (
      <div className="bos">
        <div className="donen" />
      </div>
    );
  if (sonuc.kisiler.length === 0 && sonuc.vakiflar.length === 0)
    return (
      <div className="bos">
        <Ikon ad="ara" boyut={32} />
        “{q.trim()}” için sonuç bulunamadı.
      </div>
    );

  return (
    <>
      {sonuc.vakiflar.length > 0 && (
        <Grup baslik="Vakıflar" sayi={sonuc.vakiflar.length}>
          {sonuc.vakiflar.map((v) => (
            <div
              key={v.id}
              className="satir tiklanir"
              tabIndex={0}
              onClick={() => setVakif({ id: v.id, ad: v.ad, il: v.il })}
              onKeyDown={(e) => e.key === 'Enter' && setVakif({ id: v.id, ad: v.ad, il: v.il })}
            >
              <span className="vakif-avatar">
                <Ikon ad="bina" boyut={20} />
              </span>
              <div className="satir-orta">
                <div className="satir-ad">{sydv(v.ad)}</div>
                <div className="alt-yazi">{`${v.ilce && v.ilce !== v.ad ? `${v.ilce} / ` : ''}${v.il} · ${v.personel_sayisi} kişi`}</div>
              </div>
              <span style={{ color: 'var(--pasif)' }}>
                <Ikon ad="sag" />
              </span>
            </div>
          ))}
        </Grup>
      )}
      {sonuc.kisiler.length > 0 && (
        <Grup baslik="Kişiler" sayi={sonuc.kisiler.length}>
          {sonuc.kisiler.map((k) => (
            <KisiSatiri key={k.id} kisi={k} islem={islem} ozet={ozetler[k.id]} sohbetVar={sohbetler.includes(k.id)} />
          ))}
        </Grup>
      )}
    </>
  );
}
