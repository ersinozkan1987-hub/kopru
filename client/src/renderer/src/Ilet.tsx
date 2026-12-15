import { useEffect, useMemo, useState } from 'react';
import { aramaMetni, grupSohbeti, type ListeKisi } from '@sydv/shared';
import { ILETME_UST, type GecmisKayit, type KisiListesi } from '../../ortak';
import { sohbetApi } from './api';
import { GrupAvatar } from './Grup';
import { Ikon, Tik } from './Ikon';
import { Avatar, HataKutusu, Pencerecik, tamAd, useGonderim, vakifSatiri } from './ortak';

/** İletilebilecek sohbet: kişi ya da üyesi olduğum grup (sohbet kimliğiyle). */
interface Aday {
  id: number;
  ad: string;
  alt: string;
  kisi?: ListeKisi;
  coklu?: boolean;
}

/** Mesajın iletildiği sohbet: kimliği ve listede görünen adı. */
export type IletHedefi = Pick<Aday, 'id' | 'ad'>;

const kisiAdayi = (k: ListeKisi): Aday => ({ id: k.id, ad: tamAd(k), alt: `${k.unvan} · ${vakifSatiri(k)}`, kisi: k });

/**
 * Mesajı iletmek için sohbet seçtirir: son yazışılanlar önce, ad ya da vakıf yazılarak süzülür; listede olmayan kişi
 * sunucuda aranır. En çok ILETME_UST sohbet seçilir.
 */
export function IletPenceresi({
  mesaj,
  liste,
  haric,
  benId,
  ilet,
  kapat,
}: {
  mesaj: GecmisKayit;
  liste: KisiListesi;
  /** Mesajın bulunduğu sohbet (listede gösterilmez). */
  haric: number;
  benId: number;
  ilet: (hedefler: IletHedefi[]) => Promise<void>;
  kapat: () => void;
}) {
  const [q, setQ] = useState('');
  const [bulunan, setBulunan] = useState<ListeKisi[]>([]);
  const [secilen, setSecilen] = useState<Aday[]>([]);
  const { bekle, hata, gonder } = useGonderim(kapat);
  const dolu = secilen.length >= ILETME_UST;

  useEffect(() => {
    if (q.trim().length < 2) return setBulunan([]);
    let guncel = true;
    const z = setTimeout(
      () =>
        void sohbetApi
          .ara(q)
          .then((s) => guncel && setBulunan(s.kisiler))
          .catch(() => {}),
      250,
    );
    return () => {
      guncel = false;
      clearTimeout(z);
    };
  }, [q]);

  const adaylar = useMemo(() => {
    const yerel = new Map<number, Aday>();
    for (const g of liste.gruplar)
      if (!g.vakif || g.uye_sayisi > 1)
        yerel.set(grupSohbeti(g.id), { id: grupSohbeti(g.id), ad: g.ad, alt: g.vakif ? 'Vakıf grubu' : g.coklu ? 'Çoklu sohbet' : 'Grup', coklu: g.coklu });
    for (const k of liste.kisiler) if (k.id !== benId && !k.engelli) yerel.set(k.id, kisiAdayi(k));
    yerel.delete(haric);
    const sira = new Map(liste.sohbetler.map((id, i) => [id, i]));
    const a = aramaMetni(q);
    const uyan = [...yerel.values()]
      .filter((x) => !a || aramaMetni(`${x.ad} ${x.alt}`).includes(a))
      .sort((x, y) => (sira.get(x.id) ?? Infinity) - (sira.get(y.id) ?? Infinity) || x.ad.localeCompare(y.ad, 'tr'));
    // Sunucu aramasının bulduğu, listede olmayan kişiler sona eklenir.
    const ek = bulunan.filter((k) => k.id !== benId && k.id !== haric && !k.engelli && !yerel.has(k.id)).map(kisiAdayi);
    return [...uyan, ...ek].slice(0, 40);
  }, [liste, bulunan, q, haric, benId]);

  const degistir = (a: Aday) => setSecilen(secilen.some((x) => x.id === a.id) ? secilen.filter((x) => x.id !== a.id) : [...secilen, a]);

  return (
    <Pencerecik baslik="Mesajı ilet" kapat={kapat}>
      <div className="alinti ilet-ozet">
        <b>{mesaj.dosya ? 'Dosya' : 'Mesaj'}</b>
        <span>{mesaj.dosya ? mesaj.dosya.ad : mesaj.metin}</span>
      </div>
      {secilen.length > 0 && (
        <div className="grup-secilen">
          {secilen.map((a) => (
            <button key={a.id} className="etiket" title="Çıkar" onClick={() => degistir(a)}>
              {a.ad} <Ikon ad="kapat" boyut={11} />
            </button>
          ))}
        </div>
      )}
      <label className="arama-alani cerceveli">
        <Ikon ad="ara" />
        <span className="gizli-etiket">Sohbet ara</span>
        <input placeholder="Kişi, grup ya da vakıf yazın" value={q} autoFocus onChange={(e) => setQ(e.target.value)} />
      </label>
      <div className="grup-kisi-liste">
        {adaylar.map((a) => {
          const secili = secilen.some((x) => x.id === a.id);
          return (
            <button key={a.id} className={`satir tiklanir ${secili ? 'secili' : ''}`} aria-pressed={secili} disabled={!secili && dolu} onClick={() => degistir(a)}>
              {a.kisi ? <Avatar kisi={a.kisi} boyut={34} /> : <GrupAvatar boyut={34} coklu={a.coklu} />}
              <div className="satir-orta">
                <span className="satir-ad">{a.ad}</span>
                <span className="satir-bilgi">{a.alt}</span>
              </div>
              <span className={`secim-isareti ${secili ? 'secili' : ''}`}>{secili && <Tik cift={false} title="Seçildi" />}</span>
            </button>
          );
        })}
        {adaylar.length === 0 && <p className="not">Bu adla sohbet bulunamadı.</p>}
      </div>
      {dolu && <p className="not">Bir mesajı aynı anda en çok {ILETME_UST} sohbete iletebilirsiniz.</p>}
      {hata && <HataKutusu metin={hata} />}
      <p className="not">Alıcılarda mesajın üstünde “İletildi” yazar.{mesaj.dosya ? ' Dosya yeniden yüklenmez.' : ''}</p>
      <div className="dugmeler">
        <button className="dugme ikincil" onClick={kapat}>
          Vazgeç
        </button>
        <button className="dugme" disabled={bekle || secilen.length === 0} onClick={() => void gonder(() => ilet(secilen))}>
          {secilen.length > 1 ? `${secilen.length} sohbete ilet` : 'İlet'}
        </button>
      </div>
    </Pencerecik>
  );
}
