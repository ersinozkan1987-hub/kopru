import { useCallback, useMemo, useState, type ReactNode } from 'react';
import { DURUM_ADI, grupSohbeti, type Durum, type Grup as GrupBilgi, type ListeKisi } from '@sydv/shared';
import type { KisiListesi as Liste, SohbetOzeti } from '../../ortak';
import { api } from './api';
import { Ikon } from './Ikon';
import { Avatar, BaglamMenusu, Onay, sonGorulmeKisa, sonGorulmeYaz, vakifSatiri, useDakika, vakifAdi, zamanKisa, tamAd } from './ortak';
import type { Islem } from './Ana';
import { GrupAvatar, YeniGrup } from './Grup';

const CEVRIMICI: Durum[] = ['cevrimici', 'mesgul', 'disarida'];

/** Favoriler kişinin kendi listesidir; favori olmayan son sohbetler ayrıca gösterilir. */
export function KisiListesi({ liste, islem, benId }: { liste: Liste; islem: Islem; benId: number }) {
  const { okunmamis, sohbetler, ozetler, tumu } = liste;
  // Göreli zamanlar için tek zamanlayıcı (satır başına bir tane değil); satırlar bu bileşenle birlikte yenilenir.
  useDakika();
  const sohbetKumesi = useMemo(() => new Set(sohbetler), [sohbetler]);
  const sessizler = useMemo(() => new Set(liste.sessiz), [liste.sessiz]);
  const harita = useMemo(() => new Map(liste.kisiler.filter((k) => k.id !== benId).map((k) => [k.id, k])), [liste.kisiler, benId]);
  /**
   * Okunmamış mesajı olan sohbetler, en yeni mesaj üstte: listenin başında ayrı bölümde durur, okununca kendi bölümüne
   * döner. Pencere dar olduğu için alttaki bir sohbete gelen mesaj yoksa ekranın dışında kalırdı. Sessize alınan sohbet
   * buraya girmez; yerinde, gri sayıyla kalır.
   */
  const okunmamislar = useMemo(() => {
    const grupBul = (id: number): { grup: GrupBilgi; eski: boolean } | undefined => {
      const uye = liste.gruplar.find((g) => grupSohbeti(g.id) === id);
      if (uye) return { grup: uye, eski: false };
      const eski = liste.eskiGruplar.find((g) => grupSohbeti(g.id) === id);
      return eski && { grup: eski, eski: true };
    };
    return Object.keys(okunmamis)
      .map(Number)
      .filter((id) => okunmamis[id]! > 0 && !sessizler.has(id))
      .map((id) => ({ id, sayi: okunmamis[id]!, grup: grupBul(id), kisi: harita.get(id) }))
      .filter((s) => s.grup || (s.kisi && !s.kisi.engelli))
      .sort((a, b) => (ozetler[b.id]?.zaman ?? '').localeCompare(ozetler[a.id]?.zaman ?? ''));
  }, [okunmamis, sessizler, liste.gruplar, liste.eskiGruplar, harita, ozetler]);
  /** "Okunmamış" bölümünde gösterilen sohbetler: kendi bölümlerinde ikinci kez gösterilmez. */
  const ustte = useMemo(() => new Set(okunmamislar.map((s) => s.id)), [okunmamislar]);
  const gruplar = useMemo(() => {
    const kisiler = [...harita.values()];
    // Favorilerde son yazışılan üstte, sonra ada göre.
    const sira = (a: ListeKisi, b: ListeKisi) =>
      (ozetler[b.id]?.zaman ?? '').localeCompare(ozetler[a.id]?.zaman ?? '') || a.ad.localeCompare(b.ad, 'tr');
    const favori = kisiler.filter((k) => k.favori && !k.engelli && !ustte.has(k.id)).sort(sira);
    const diger = sohbetler
      .map((id) => harita.get(id))
      .filter((k): k is ListeKisi => !!k && !k.favori && !k.engelli && !ustte.has(k.id))
      .slice(0, 30);
    // Geçici: kayıtlı herkes; çevrimiçi olanlar önce, sonra vakıf ve ada göre.
    const herkes = tumu
      .map((id) => harita.get(id))
      .filter((k): k is ListeKisi => !!k && !k.engelli)
      .sort(
        (a, b) =>
          Number(CEVRIMICI.includes(b.durum)) - Number(CEVRIMICI.includes(a.durum)) ||
          a.vakif.ad.localeCompare(b.vakif.ad, 'tr') ||
          a.ad.localeCompare(b.ad, 'tr'),
      );
    return [
      { ad: 'Favoriler · Çevrimiçi', kisiler: favori.filter((k) => CEVRIMICI.includes(k.durum)), hep: tumu.length === 0 },
      { ad: 'Favoriler · Çevrimdışı', kisiler: favori.filter((k) => !CEVRIMICI.includes(k.durum)), hep: false },
      { ad: 'Diğer sohbetler', kisiler: diger, hep: false },
      { ad: 'Tüm kullanıcılar', kisiler: herkes, hep: false, tum: true },
    ];
  }, [harita, sohbetler, ozetler, tumu, ustte]);

  const okunmamisBolumu = okunmamislar.length > 0 && (
    <Grup baslik="Okunmamış" sayi={`${okunmamislar.length} sohbet · ${okunmamislar.reduce((t, s) => t + s.sayi, 0)} mesaj`} vurgulu>
      {okunmamislar.map((s) =>
        s.grup ? (
          <GrupSatiri
            key={s.id}
            grup={s.grup.grup}
            eski={s.grup.eski}
            okunmamis={s.sayi}
            ozet={ozetler[s.id]}
            sohbetVar={s.grup.eski || sohbetKumesi.has(s.id)}
            sessiz={false}
            islem={islem}
            benId={benId}
            yeni
          />
        ) : (
          <KisiSatiri key={s.id} kisi={s.kisi!} okunmamis={s.sayi} ozet={ozetler[s.id]} islem={islem} sohbetVar={sohbetKumesi.has(s.id)} yeni />
        ),
      )}
    </Grup>
  );
  const grupBolumu = <GrupBolumu liste={liste} ustte={ustte} islem={islem} benId={benId} />;
  if (!okunmamisBolumu && gruplar.every((g) => g.kisiler.length === 0))
    return (
      <>
        {grupBolumu}
        <div className="bos">
          <Ikon ad="mesaj" boyut={36} />
          <div>
            <b style={{ color: 'var(--yazi)' }}>Henüz kimse yok</b>
            <br />
            Yukarıdan kişi ya da vakıf arayın; herkese doğrudan yazabilirsiniz. Sık yazıştıklarınızı yıldızla favorilerinize ekleyin.
          </div>
        </div>
      </>
    );

  return (
    <>
      {okunmamisBolumu}
      {grupBolumu}
      {gruplar.map(
        (g) =>
          (g.hep || g.kisiler.length > 0) && (
            <Grup key={g.ad} baslik={g.ad} sayi={g.kisiler.length}>
              {g.kisiler.map((k) => (
                <KisiSatiri
                  key={k.id}
                  kisi={k}
                  okunmamis={g.tum ? undefined : okunmamis[k.id]}
                  ozet={g.tum ? undefined : ozetler[k.id]}
                  islem={islem}
                  sohbetVar={sohbetKumesi.has(k.id)}
                  sessiz={sessizler.has(k.id)}
                />
              ))}
            </Grup>
          ),
      )}
    </>
  );
}

/**
 * Vakıf grubu, üyesi olduğum serbest gruplar ve çoklu sohbetler; altında "Yeni grup kur".
 * `ustte`: "Okunmamış" bölümünde gösterilen sohbetler; burada yinelenmez.
 */
function GrupBolumu({ liste, ustte, islem, benId }: { liste: Liste; ustte: Set<number>; islem: Islem; benId: number }) {
  const [yeni, setYeni] = useState(false);
  const kapat = useCallback(() => setYeni(false), []);
  // Tek kişilik vakıf grubunda yazışacak kimse yoktur.
  // Henüz yazılmamış çoklu sohbet (açılıp yazılmadan kapatılan) listede gösterilmez.
  const gorunen = liste.gruplar.filter(
    (g) => (!g.vakif || g.uye_sayisi > 1) && (!g.coklu || liste.ozetler[grupSohbeti(g.id)]) && !ustte.has(grupSohbeti(g.id)),
  );
  const eskiler = liste.eskiGruplar.filter((g) => !ustte.has(grupSohbeti(g.id)));
  return (
    <Grup baslik="Gruplar" sayi={gorunen.length + eskiler.length}>
      {gorunen.map((g) => {
        const id = grupSohbeti(g.id);
        return (
          <GrupSatiri
            key={g.id}
            grup={g}
            okunmamis={liste.okunmamis[id]}
            ozet={liste.ozetler[id]}
            sohbetVar={liste.sohbetler.includes(id)}
            sessiz={liste.sessiz.includes(id)}
            islem={islem}
            benId={benId}
          />
        );
      })}
      {/* Üyesi olmadığım ama yazışması bu bilgisayarda duran gruplar: okunur, yazılamaz; kullanıcı silene dek durur. */}
      {eskiler.map((g) => {
        const id = grupSohbeti(g.id);
        return <GrupSatiri key={g.id} grup={g} eski okunmamis={liste.okunmamis[id]} ozet={liste.ozetler[id]} sohbetVar sessiz={false} islem={islem} benId={benId} />;
      })}
      <button className="satir tiklanir grup-yeni" onClick={() => setYeni(true)}>
        <span className="avatar" style={{ width: 42, height: 42 }}>
          <span className="avatar-yuz grup-yuz arti">
            <Ikon ad="arti" boyut={20} />
          </span>
        </span>
        <span className="satir-ad">Yeni grup kur</span>
      </button>
      {yeni && <YeniGrup benId={benId} oneri={liste.kisiler.filter((k) => k.id !== benId)} kapat={kapat} />}
    </Grup>
  );
}

/** Sessize alınan sohbette okunmamış sayısı gri olur, yanında sessiz simgesi durur. */
function OkunmamisRozeti({ sayi, sessiz }: { sayi?: number; sessiz?: boolean }) {
  return (
    <>
      {sessiz && (
        <span className="sessiz-isaret" title="Sessizde: bu sohbetten bildirim gelmez" aria-label="Sessizde">
          <Ikon ad="sessiz" boyut={14} />
        </span>
      )}
      {!!sayi && <span className={`rozet ${sessiz ? 'sessiz' : ''}`}>{sayi}</span>}
    </>
  );
}

/** Sağ tık menüsünde sessize alma ve sesi açma. */
function SessizMenuOgesi({ id, sessiz, islem }: { id: number; sessiz: boolean; islem: Islem }) {
  return (
    <button role="menuitem" className="menu-oge" onClick={islem(() => api.sessizeAl(id, !sessiz))}>
      <Ikon ad={sessiz ? 'ses' : 'sessiz'} boyut={17} />
      {sessiz ? 'Sesi aç' : 'Sessize al'}
    </button>
  );
}

function GrupSatiri({
  grup,
  eski = false,
  okunmamis,
  ozet,
  sohbetVar,
  sessiz,
  islem,
  benId,
  yeni = false,
}: {
  grup: GrupBilgi;
  /** Üyesi değilim: yazışma okunur, yazılamaz; sessize alma ve ayrılma yoktur. */
  eski?: boolean;
  okunmamis?: number;
  ozet?: SohbetOzeti;
  sohbetVar: boolean;
  sessiz: boolean;
  islem: Islem;
  benId: number;
  /** "Okunmamış" bölümündeki satır: bölüme girerken bir kez vurgulanır. */
  yeni?: boolean;
}) {
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  const kapat = useCallback(() => setMenu(null), []);
  const [silSor, setSilSor] = useState(false);
  const silKapat = useCallback(() => setSilSor(false), []);
  const [cikSor, setCikSor] = useState(false);
  const cikKapat = useCallback(() => setCikSor(false), []);
  const tur = grup.vakif ? 'Vakıf grubu' : grup.coklu ? 'Çoklu sohbet' : 'Grup';
  const id = grupSohbeti(grup.id);
  const ac = () => void api.sohbetAc(id);
  const durum = eski ? (grup.coklu ? 'çıktınız' : 'üyesi değilsiniz') : `${grup.uye_sayisi} üye`;
  const acMetni = eski ? 'Yazışmayı aç' : 'Gruba yaz';
  return (
    <div
      className={`satir tiklanir ${eski ? 'soluk' : ''} ${okunmamis && !sessiz ? 'okunmamis' : ''} ${yeni ? 'yeni' : ''}`}
      onDoubleClick={ac}
      onKeyDown={(e) => e.key === 'Enter' && e.target === e.currentTarget && ac()}
      onContextMenu={(e) => (e.preventDefault(), setMenu({ x: e.clientX, y: e.clientY }))}
      tabIndex={0}
      title={`${grup.ad} — ${durum}`}
    >
      <GrupAvatar boyut={42} coklu={grup.coklu} />
      <div className="satir-orta">
        <div className="satir-ust">
          <span className="satir-ad">{grup.ad}</span>
          {ozet && <span className="satir-zaman">{zamanKisa(ozet.zaman)}</span>}
        </div>
        <span className="satir-bilgi">{`${tur} · ${durum}`}</span>
        {ozet && (
          <div className="satir-alt">
            <span className="alt-yazi">{`${ozet.giden ? 'Siz: ' : ''}${ozet.metin}`}</span>
            <OkunmamisRozeti sayi={okunmamis} sessiz={sessiz} />
          </div>
        )}
      </div>
      <div className="satir-eylem">
        <button className="ikon-dugme kucuk vurgulu" aria-label={acMetni} title={acMetni} onClick={ac}>
          <Ikon ad="mesaj" boyut={17} />
        </button>
      </div>
      {menu && (
        <BaglamMenusu x={menu.x} y={menu.y} kapat={kapat}>
          <button role="menuitem" className="menu-oge" onClick={ac}>
            <Ikon ad="mesaj" boyut={17} />
            {acMetni}
          </button>
          {!eski && <SessizMenuOgesi id={id} sessiz={sessiz} islem={islem} />}
          {!eski && !grup.vakif && (
            <button role="menuitem" className="menu-oge" onClick={() => setCikSor(true)}>
              <Ikon ad="cikis" boyut={17} />
              {grup.coklu ? 'Sohbetten çık' : 'Gruptan ayrıl'}
            </button>
          )}
          {sohbetVar && (
            <button role="menuitem" className="menu-oge" onClick={() => setSilSor(true)}>
              <Ikon ad="cop" boyut={17} />
              Sohbeti sil
            </button>
          )}
        </BaglamMenusu>
      )}
      {cikSor && (
        <Onay
          ikon="cikis"
          tehlike
          baslik={grup.coklu ? 'Sohbetten çıkılsın mı?' : 'Gruptan ayrılınsın mı?'}
          not={
            grup.coklu
              ? 'Yazışma bu bilgisayarda okunur kalır. Geri dönmek için sohbettekilerden birinin sizi yeniden eklemesi gerekir.'
              : 'Yazışma bu bilgisayarda okunur kalır. Geri dönmek için yöneticinin sizi yeniden eklemesi gerekir.'
          }
          onayMetni={grup.coklu ? 'Sohbetten çık' : 'Gruptan ayrıl'}
          onayla={islem(() => api.grupUyeCikar(grup.id, benId))}
          kapat={cikKapat}
        >
          <b>{grup.ad}</b> artık size mesaj getirmeyecek.
        </Onay>
      )}
      {silSor && (
        <Onay
          ikon="cop"
          tehlike
          baslik="Sohbet silinsin mi?"
          not={eski ? 'Geri alınamaz. Diğer üyelerdeki kopyalar silinmez.' : 'Geri alınamaz. Diğer üyelerdeki kopyalar silinmez; gruptan ayrılmış olmazsınız.'}
          onayMetni="Sohbeti sil"
          onayla={islem(() => api.sohbetSil(id))}
          kapat={silKapat}
        >
          <b>{grup.ad}</b> grubundaki tüm mesajlar bu bilgisayardan silinecek.
        </Onay>
      )}
    </div>
  );
}

/**
 * Açılıp kapanan liste bölümü; `ek` başlığın yanında durur (ör. ünvandakilerin hepsine yaz).
 * `vurgulu`: başlık vurgu renginde yazılır ("Okunmamış" bölümü).
 */
export function Grup({
  baslik,
  sayi,
  children,
  ek,
  vurgulu = false,
}: {
  baslik: string;
  sayi: number | string;
  children: ReactNode;
  ek?: ReactNode;
  vurgulu?: boolean;
}) {
  const [acik, setAcik] = useState(true);
  const dugme = (
    <button className={`grup-baslik ${acik ? '' : 'kapali'} ${vurgulu ? 'vurgulu' : ''}`} aria-expanded={acik} onClick={() => setAcik(!acik)}>
      {baslik}
      <span className="sayi">
        {sayi}
        <Ikon ad="asagi" boyut={14} />
      </span>
    </button>
  );
  return (
    <div>
      {ek ? (
        <div className="grup-baslik-satir">
          {dugme}
          {ek}
        </div>
      ) : (
        dugme
      )}
      {acik && children}
    </div>
  );
}

export function KisiSatiri({
  kisi,
  okunmamis,
  ozet,
  islem,
  kendisi,
  sohbetVar,
  sessiz = false,
  yeni = false,
}: {
  kisi: ListeKisi;
  okunmamis?: number;
  ozet?: SohbetOzeti;
  islem: Islem;
  kendisi?: boolean;
  sohbetVar?: boolean;
  sessiz?: boolean;
  /** "Okunmamış" bölümündeki satır: bölüme girerken bir kez vurgulanır. */
  yeni?: boolean;
}) {
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  const kapat = useCallback(() => setMenu(null), []);
  const [silSor, setSilSor] = useState(false);
  const silKapat = useCallback(() => setSilSor(false), []);
  const durumAdi = kisi.durum === 'cevrimdisi' ? sonGorulmeYaz(kisi.son_gorulme) : DURUM_ADI[kisi.durum];
  const durumMetni = `${durumAdi}${kisi.durum_mesaji ? ` · ${kisi.durum_mesaji}` : ''}`;

  if (kendisi)
    return (
      <div className="satir">
        <Avatar kisi={kisi} durum={kisi.durum} boyut={42} vurgu />
        <div className="satir-orta">
          <div className="satir-ad">
            {tamAd(kisi)} <small>(siz)</small>
          </div>
          <div className="alt-yazi">{DURUM_ADI[kisi.durum]}</div>
        </div>
      </div>
    );

  // Sağ üst: sohbet varsa son mesaj saati, yoksa kısa durum ("Çevrimiçi", "1 sa önce").
  const sagUst = ozet ? zamanKisa(ozet.zaman) : kisi.durum === 'cevrimdisi' ? sonGorulmeKisa(kisi.son_gorulme) : DURUM_ADI[kisi.durum];
  const ac = () => !kisi.engelli && void api.sohbetAc(kisi.id);
  const favoriDegistir = islem(() => (kisi.favori ? api.favoriCikar(kisi.id) : api.favoriEkle(kisi.id)));

  return (
    <div
      className={`satir tiklanir ${okunmamis && !sessiz ? 'okunmamis' : ''} ${kisi.engelli ? 'soluk' : ''} ${yeni ? 'yeni' : ''}`}
      onDoubleClick={ac}
      onKeyDown={(e) => e.key === 'Enter' && e.target === e.currentTarget && ac()}
      onContextMenu={(e) => (e.preventDefault(), setMenu({ x: e.clientX, y: e.clientY }))}
      tabIndex={0}
      title={`${tamAd(kisi)} — ${kisi.unvan}, ${vakifAdi(kisi)}\n${durumMetni}`}
    >
      <Avatar kisi={kisi} durum={kisi.durum} boyut={42} />
      <div className="satir-orta">
        <div className="satir-ust">
          <span className="satir-ad">{tamAd(kisi)}</span>
          {!kisi.engelli && <span className={`satir-zaman ${ozet ? '' : `durum-${kisi.durum}`}`}>{sagUst}</span>}
        </div>
        {ozet ? (
          <>
            <span className="satir-bilgi">{`${kisi.unvan} · ${vakifSatiri(kisi)}`}</span>
            <div className="satir-alt">
              <span className="alt-yazi">{`${ozet.giden ? 'Siz: ' : ''}${ozet.metin}`}</span>
              <OkunmamisRozeti sayi={okunmamis} sessiz={sessiz} />
            </div>
          </>
        ) : (
          <>
            <span className="satir-bilgi koyu">{kisi.unvan}</span>
            <span className="satir-bilgi">{vakifSatiri(kisi)}</span>
          </>
        )}
      </div>
      {kisi.engelli ? (
        <span className="etiket">Engelli</span>
      ) : (
        <div className="satir-eylem">
          <button
            className={`ikon-dugme kucuk yildiz ${kisi.favori ? 'dolu' : ''}`}
            aria-label={kisi.favori ? 'Favorilerimden çıkar' : 'Favorilerime ekle'}
            title={kisi.favori ? 'Favorilerimden çıkar' : 'Favorilerime ekle'}
            onClick={favoriDegistir}
          >
            <Ikon ad="yildiz" boyut={17} dolu={kisi.favori} />
          </button>
          <button className="ikon-dugme kucuk vurgulu" aria-label="Mesaj yaz" title="Mesaj yaz" onClick={ac}>
            <Ikon ad="mesaj" boyut={17} />
          </button>
        </div>
      )}
      {menu && (
        <BaglamMenusu x={menu.x} y={menu.y} kapat={kapat}>
          {!kisi.engelli && (
            <button role="menuitem" className="menu-oge" onClick={ac}>
              <Ikon ad="mesaj" boyut={17} />
              Mesaj yaz
            </button>
          )}
          {!kisi.engelli && (
            <button role="menuitem" className="menu-oge" onClick={favoriDegistir}>
              <Ikon ad="yildiz" boyut={17} dolu={kisi.favori} />
              {kisi.favori ? 'Favorilerimden çıkar' : 'Favorilerime ekle'}
            </button>
          )}
          {!kisi.engelli && <SessizMenuOgesi id={kisi.id} sessiz={sessiz} islem={islem} />}
          {sohbetVar && (
            <button role="menuitem" className="menu-oge" onClick={() => setSilSor(true)}>
              <Ikon ad="cop" boyut={17} />
              Sohbeti sil
            </button>
          )}
          <div className="menu-ayrac" />
          {kisi.engelli ? (
            <button role="menuitem" className="menu-oge" onClick={islem(() => api.engelKaldir(kisi.id))}>
              <Ikon ad="engel" boyut={17} />
              Engeli kaldır
            </button>
          ) : (
            <button role="menuitem" className="menu-oge tehlike" onClick={islem(() => api.engelle(kisi.id))}>
              <Ikon ad="engel" boyut={17} />
              Engelle
            </button>
          )}
        </BaglamMenusu>
      )}
      {silSor && (
        <Onay
          ikon="cop"
          tehlike
          baslik="Sohbet silinsin mi?"
          not="Geri alınamaz. Karşı taraftaki kopya silinmez."
          onayMetni="Sohbeti sil"
          onayla={islem(() => api.sohbetSil(kisi.id))}
          kapat={silKapat}
        >
          <b>{tamAd(kisi)}</b> ile tüm mesajlarınız bu bilgisayardan silinecek.
        </Onay>
      )}
    </div>
  );
}

/* ---------- Arama ---------- */
