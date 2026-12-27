import { useCallback, useEffect, useRef, useState } from 'react';
import type { IlOzeti, KopruYonetimOzeti, YoneticiBasvuru, YoneticiVakif, YonetimOzeti } from '@sydv/shared';
import { api, hataMetni } from './api';
import { Ikon } from './Ikon';
import { vakifYazi } from './Uyelik';
import { Yonetim } from './Yonetim';
import { useEsc, PanelBasligi, HataKutusu, tamAd, yerAdi } from './ortak';

/** Başvurunun neden yönetimde olduğu, satırdaki etiket. */
const TUR_ADI: Record<YoneticiBasvuru['tur'], string> = {
  mudurluk: 'Müdürlük',
  devir: 'Hesap devri',
  yetkili: 'Yetkili hesap',
  mudursuz: 'Müdürü yok',
};

/**
 * Köprü yönetimi (yalnızca yönetici). Açılışta kararınızı bekleyen başvurular ve yetki alanındaki iller; ile tıklayınca
 * ilin bütün vakıfları, aramayla herhangi bir vakıf. Vakfa ya da başvuruya tıklayınca o vakfın yönetim paneli açılır
 * (müdür belirleme, müdür daveti, başvurular). Tek ilin sorumlusu il listesini görmez, doğrudan kendi iline girer.
 * Binlerce vakıfta da listeler sınırlıdır: il sayısı sabit (81), bir ilde en çok ~40 vakıf.
 */
export function Yonetici({ kapat, degisti }: { kapat: () => void; degisti: () => void }) {
  const [q, setQ] = useState('');
  const [ozet, setOzet] = useState<KopruYonetimOzeti | null>(null);
  const [il, setIl] = useState<string | null>(null);
  /** Aramanın ya da ilin vakıfları; hangisi için alındığı (`anahtar`) ile: eski yanıt yeni görünümde gösterilmez. */
  const [liste, setListe] = useState<{ anahtar: string; vakiflar: YoneticiVakif[] } | null>(null);
  const [secili, setSecili] = useState<YonetimOzeti | null>(null);
  /**
   * Son tıklanan vakıf; panel kapanınca null. Yalnızca onun yanıtı gösterilir: geç gelen yanıt başka vakfın panelini öne
   * getirse davet kodu yanlış vakıf için üretilebilirdi, kapatılan panel de kendiliğinden açılırdı.
   */
  const istenen = useRef<number | null>(null);
  const [hata, setHata] = useState('');

  const aranan = q.trim();
  const tekIl = ozet?.iller.length === 1 ? ozet.iller[0]!.il : null;
  const acikIl = il ?? tekIl;
  const anahtar = aranan ? `q:${aranan}` : acikIl ? `il:${acikIl}` : null;

  const ozetYukle = useCallback(
    () =>
      api
        .yoneticiOzet()
        .then((o) => (setOzet(o), setHata('')))
        .catch((e) => setHata(hataMetni(e))),
    [],
  );
  const listeYukle = useCallback(() => {
    if (anahtar === null) return Promise.resolve();
    return api
      .yoneticiVakiflar(aranan, aranan ? undefined : (acikIl ?? undefined))
      .then((l) => (setListe({ anahtar, vakiflar: l.vakiflar }), setHata('')))
      .catch((e) => setHata(hataMetni(e)));
  }, [anahtar, aranan, acikIl]);

  useEffect(() => void ozetYukle(), [ozetYukle]);
  useEffect(() => {
    const z = setTimeout(() => void listeYukle(), aranan ? 200 : 0);
    return () => clearTimeout(z);
  }, [listeYukle, aranan]);
  const vakifGetir = useCallback((id: number) => api.yonetim(id).then((o) => void (istenen.current === id && setSecili(o))), []);
  // Yeni başvuru ya da katılım: özet, liste ve açık vakıf tazelenir.
  const seciliId = secili?.vakif.id;
  useEffect(
    () =>
      api.olay((o) => {
        if (o.t !== 'yonetim') return;
        void ozetYukle();
        void listeYukle();
        if (seciliId !== undefined) void vakifGetir(seciliId).catch(() => {});
      }),
    [ozetYukle, listeYukle, vakifGetir, seciliId],
  );

  const ac = (id: number) => {
    istenen.current = id;
    return vakifGetir(id).catch((e) => void (istenen.current === id && setHata(hataMetni(e))));
  };

  useEsc(kapat, !secili);

  if (secili)
    return (
      <Yonetim
        key={secili.vakif.id}
        ozet={secili}
        vakifId={secili.vakif.id}
        yenile={() => vakifGetir(secili.vakif.id)}
        kapat={() => ((istenen.current = null), setSecili(null), void ozetYukle(), void listeYukle(), degisti())}
      />
    );

  const vakiflar = liste && liste.anahtar === anahtar ? liste.vakiflar : null;
  const ilOzeti = acikIl ? ozet?.iller.find((i) => i.il === acikIl) : undefined;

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
          {aranan ? (
            <>
              {vakiflar?.length === 0 && <p className="not">Bu adla vakıf yok. İlçe ya da il adıyla arayın.</p>}
              {vakiflar?.map((v) => <VakifSatiri key={v.id} v={v} ac={() => void ac(v.id)} />)}
            </>
          ) : acikIl ? (
            <IlSayfasi
              il={acikIl}
              ozet={ilOzeti}
              vakiflar={vakiflar}
              geri={tekIl ? null : () => setIl(null)}
              basvurular={ozet?.basvurular.filter((b) => b.vakif.il === acikIl) ?? []}
              ac={(id) => void ac(id)}
            />
          ) : (
            ozet && <Acilis ozet={ozet} ilSec={setIl} ac={(id) => void ac(id)} />
          )}
        </div>
      </div>
    </div>
  );
}

/** Açılış: kararınızı bekleyen başvurular, katılımı olan iller, katlanmış öteki iller. */
function Acilis({ ozet, ilSec, ac }: { ozet: KopruYonetimOzeti; ilSec: (il: string) => void; ac: (vakifId: number) => void }) {
  const etkin = ozet.iller.filter((i) => i.katilan > 0 || i.bekleyen > 0);
  const oteki = ozet.iller.filter((i) => i.katilan === 0 && i.bekleyen === 0);
  return (
    <>
      <Bekleyenler basvurular={ozet.basvurular} toplam={ozet.bekleyen} ac={ac} />
      <h4>İller</h4>
      {etkin.length === 0 && <p className="not">Henüz hiçbir ilde üye yok. İl ya da vakıf adıyla arayın.</p>}
      {etkin.map((i) => (
        <IlSatiri key={i.il} i={i} sec={() => ilSec(i.il)} />
      ))}
      {oteki.length > 0 && (
        <details className="katlanir">
          <summary>Henüz katılım olmayan {oteki.length} il</summary>
          {oteki.map((i) => (
            <IlSatiri key={i.il} i={i} sec={() => ilSec(i.il)} />
          ))}
        </details>
      )}
    </>
  );
}

/** İlin sayfası: o ildeki bekleyen başvurular, katılan vakıflar ve henüz katılmayanlar. */
function IlSayfasi({
  il,
  ozet,
  vakiflar,
  geri,
  basvurular,
  ac,
}: {
  il: string;
  ozet: IlOzeti | undefined;
  vakiflar: YoneticiVakif[] | null;
  geri: (() => void) | null;
  basvurular: YoneticiBasvuru[];
  ac: (vakifId: number) => void;
}) {
  const katilan = vakiflar?.filter((v) => v.uye > 0 || v.basvuru > 0) ?? [];
  const katilmayan = vakiflar?.filter((v) => v.uye === 0 && v.basvuru === 0) ?? [];
  return (
    <>
      <div className="il-basligi">
        {geri && (
          <button className="baglanti-dugme" onClick={geri}>
            <Ikon ad="geri" boyut={14} /> İller
          </button>
        )}
        <b>{yerAdi(il)}</b>
        {ozet && <span className="alt-yazi">{ilAltYazi(ozet)}</span>}
      </div>
      <Bekleyenler basvurular={basvurular} toplam={basvurular.length} ac={ac} />
      <h4>Katılan vakıflar</h4>
      {vakiflar && katilan.length === 0 && <p className="not">Bu ilde henüz üyesi olan vakıf yok.</p>}
      {katilan.map((v) => (
        <VakifSatiri key={v.id} v={v} ac={() => ac(v.id)} />
      ))}
      {katilmayan.length > 0 && (
        <>
          <h4>Henüz katılmayanlar ({katilmayan.length})</h4>
          {katilmayan.map((v) => (
            <VakifSatiri key={v.id} v={v} ac={() => ac(v.id)} />
          ))}
        </>
      )}
    </>
  );
}

function Bekleyenler({ basvurular, toplam, ac }: { basvurular: YoneticiBasvuru[]; toplam: number; ac: (vakifId: number) => void }) {
  if (toplam === 0) return null;
  return (
    <>
      <h4>
        Kararınızı bekleyenler <span className="rozet">{toplam}</span>
      </h4>
      {basvurular.map((b) => (
        <button key={b.id} className="satir uye-satir vakif-satir" onClick={() => ac(b.vakif.id)}>
          <div className="satir-orta">
            <div className="satir-ad">{tamAd(b)}</div>
            <div className="alt-yazi">{[vakifYazi(b.vakif), yerAdi(b.vakif.il), b.unvan].join(' · ')}</div>
          </div>
          <span className={`etiket${b.tur === 'mudursuz' ? ' uyari' : ''}`}>{TUR_ADI[b.tur]}</span>
          <Ikon ad="sag" boyut={15} />
        </button>
      ))}
      {toplam > basvurular.length && <p className="not">En eski {basvurular.length} başvuru gösteriliyor.</p>}
    </>
  );
}

/** "13 vakıftan 5'i katıldı · 18 üye". */
const ilAltYazi = (i: IlOzeti) =>
  i.katilan === 0 ? `${i.vakif} vakıf, henüz katılan yok` : `${i.vakif} vakıftan ${i.katilan} katıldı · ${i.uye} üye`;

function IlSatiri({ i, sec }: { i: IlOzeti; sec: () => void }) {
  return (
    <button className="satir uye-satir vakif-satir" onClick={sec}>
      <div className="satir-orta">
        <div className="satir-ad">{yerAdi(i.il)}</div>
        <div className="alt-yazi">{ilAltYazi(i)}</div>
      </div>
      {i.bekleyen > 0 && <span className="rozet">{i.bekleyen}</span>}
      {i.mudursuz > 0 && <span className="etiket uyari">{i.mudursuz} vakıfta müdür yok</span>}
      <Ikon ad="sag" boyut={15} />
    </button>
  );
}

function VakifSatiri({ v, ac }: { v: YoneticiVakif; ac: () => void }) {
  const katildi = v.uye > 0 || v.basvuru > 0;
  return (
    <button className={`satir uye-satir vakif-satir${katildi ? '' : ' soluk'}`} onClick={ac}>
      <div className="satir-orta">
        <div className="satir-ad">{vakifYazi(v)}</div>
        {/* İl merkezi vakfında ilçe ile il aynıysa bir kez yazılır. */}
        <div className="alt-yazi">{[...new Set([yerAdi(v.ilce), yerAdi(v.il)]), katildi ? `${v.uye} üye` : 'Henüz üye yok'].join(' · ')}</div>
      </div>
      {v.bekleyen > 0 && <span className="rozet">{v.bekleyen}</span>}
      {katildi && (
        // Müdürü olmayan vakfın sorumlusu varsa başvurularına o bakar: uyarı rengi kalkar.
        <span className={`etiket${v.mudur === 0 && !v.sorumlu ? ' uyari' : ''}`}>
          {v.mudur > 0 ? 'Müdür var' : v.sorumlu ? 'Sorumlu var' : 'Müdür yok'}
        </span>
      )}
      <Ikon ad="sag" boyut={15} />
    </button>
  );
}
