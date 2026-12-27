import { useCallback, useEffect, useState, type MouseEvent, type ReactNode } from 'react';
import { DUYURU_EN_UZUN_GUN, DUYURU_HATIRLATMA_SAAT, DUYURU_UST, DUYURU_VARSAYILAN_GUN, type Duyuru, type DuyuruOkuma } from '@sydv/shared';
import { vakifYetkilisi, type Ben } from '../../ortak';
import { api, hataMetni } from './api';
import { baslikAyir, baslikliMetin, duyuruSonGunu, duzMetin, gunFarki, gunSonra, katla, tarihGirdisi, zamanEtiketi } from './bicim';
import {
  Anket,
  Cip,
  DuyuruIcerik,
  DuyuruSatiri,
  hatirlatilabilir,
  hatirlatmaYazi,
  kalanGun,
  kalanYazi,
  kimeYazi,
  MetinAlani,
  sayiYaz,
  SureSecici,
  sureGunu,
  type Sure,
} from './DuyuruParcalari';
import { DUYURU_BASLIK_UST, DuyuruYaz, taslakVar } from './DuyuruYaz';
import { Ikon } from './Ikon';
import { Avatar, BaglamMenusu, HataKutusu, Onay, Pencerecik, sydv, tamAd, zamanKisa } from './ortak';

type Ekran = { t: 'liste' } | { t: 'detay'; id: number } | { t: 'okuma'; id: number; detaydan: boolean } | { t: 'yaz' };
type Suzgec = 'tumu' | 'okunmamis' | 'onay' | 'sabit';

/**
 * Duyurular: Köprü yönetimi herkese, seçtiği ünvanlara ya da seçtiği vakfa (illerle sınırlayarak), müdür ve vakıf
 * sorumlusu kendi vakfına yazar; diğerleri yalnızca okur. Gelenler bir gelen kutusu gibidir: duyuru açılınca okundu
 * sayılır ("okudum" onayı istenen hariç, ona kişi kendisi basar). Yazan kişi "Gönderdiklerim"de kaçının okuduğunu görür; kimin okuduğuna bakar,
 * okumayanlara hatırlatır, süreyi değiştirir, düzenler, sabitler ya da kaldırır.
 */
export function Duyurular({ ben, liste, yenile, kapat }: { ben: Ben; liste: Duyuru[]; yenile: () => Promise<unknown>; kapat: () => void }) {
  const yazar = !!ben.yetki?.duyuru || vakifYetkilisi(ben);
  const [ekran, setEkran] = useState<Ekran>({ t: 'liste' });
  const [sekme, setSekme] = useState<'gelen' | 'giden'>('gelen');
  const [suzgec, setSuzgec] = useState<Suzgec>('tumu');
  const [arama, setArama] = useState<string | null>(null);
  const [hata, setHata] = useState('');
  const [bilgi, setBilgi] = useState('');
  const [menu, setMenu] = useState<{ d: Duyuru; x: number; y: number } | null>(null);
  const [silinecek, setSilinecek] = useState<Duyuru | null>(null);
  const [suresi, setSuresi] = useState<Duyuru | null>(null);
  const [hatirlatilacak, setHatirlatilacak] = useState<Duyuru | null>(null);
  // Yazan kişi kendi duyurusunun başlığını ve metnini açtığı duyurunun içinde düzeltir.
  const [duzenlenen, setDuzenlenen] = useState<{
    id: number;
    baslik: string;
    govde: string;
  } | null>(null);
  const menuKapat = useCallback(() => setMenu(null), []);
  const silKapat = useCallback(() => setSilinecek(null), []);
  const sureKapat = useCallback(() => setSuresi(null), []);
  const hatirlatKapat = useCallback(() => setHatirlatilacak(null), []);
  const calistir = (p: Promise<unknown>) => (setHata(''), setBilgi(''), p.then(yenile).catch((e) => setHata(hataMetni(e))));

  // Liste panel açılınca alınır: panel kapalıyken gelen değişiklikler yalnızca okunmamış sayısına yansır, okuyan sayıları
  // da yazana ayrıca bildirilmez. Eldeki (eski olabilecek) liste o ana dek gösterilir; "duyuru yok" yazısı yanıtı bekler.
  const [tazelendi, setTazelendi] = useState(false);
  useEffect(() => {
    void yenile()
      .catch(() => {})
      .finally(() => setTazelendi(true));
  }, [yenile]);

  const gelenler = liste.filter((d) => !d.benim);
  const gidenler = liste.filter((d) => d.benim);
  const sekmeli = yazar || gidenler.length > 0;
  const okunmamis = gelenler.filter((d) => !d.okundu).length;
  const onayBekleyen = gelenler.filter((d) => d.onay && !d.okundu).length;
  const topluOkunur = gelenler.some((d) => !d.okundu && !d.onay);

  // Açık duyuru listeden düşerse (kaldırıldı, süresi doldu) listeye dönülür.
  const acik = ekran.t === 'detay' || ekran.t === 'okuma' ? liste.find((d) => d.id === ekran.id) : undefined;
  const acikYok = (ekran.t === 'detay' || ekran.t === 'okuma') && !acik;
  useEffect(() => {
    if (acikYok) setEkran({ t: 'liste' });
  }, [acikYok]);

  /** Duyuruyu açar; onay istenmeyen gelen duyuru açılınca okundu sayılır (sunucu olayı zili ve listeyi günceller). */
  const ac = (d: Duyuru) => {
    setHata('');
    setBilgi('');
    setDuzenlenen(null);
    setEkran({ t: 'detay', id: d.id });
    if (!d.okundu && !d.onay && !d.benim) void api.duyuruOkudum(d.id).catch(() => {});
  };
  const okumaAc = (d: Duyuru, detaydan: boolean) => (setHata(''), setBilgi(''), setEkran({ t: 'okuma', id: d.id, detaydan }));
  const duzenle = (d: Duyuru) => {
    const { baslik, govde } = baslikAyir(d.metin);
    setEkran({ t: 'detay', id: d.id });
    setDuzenlenen({ id: d.id, baslik: baslik ?? '', govde });
  };
  const menuAc = (d: Duyuru, e: MouseEvent<HTMLElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    setMenu({ d, x: r.right - 220, y: r.bottom + 4 });
  };

  // Esc: önce açık pencere ya da menü kapanır, sonra düzenleme, sonra bir önceki ekrana dönülür, en sonda panel kapanır.
  // Yazma ekranı kendi adımlarında geri gider.
  const pencereAcik = !!silinecek || !!suresi || !!hatirlatilacak || !!menu;
  useEffect(() => {
    const tus = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || pencereAcik || ekran.t === 'yaz') return;
      if (duzenlenen) setDuzenlenen(null);
      else if (ekran.t === 'okuma') setEkran(ekran.detaydan ? { t: 'detay', id: ekran.id } : { t: 'liste' });
      else if (ekran.t === 'detay') setEkran({ t: 'liste' });
      else if (arama !== null) setArama(null);
      else kapat();
    };
    window.addEventListener('keydown', tus);
    return () => window.removeEventListener('keydown', tus);
  }, [kapat, pencereAcik, duzenlenen, ekran, arama]);

  const kapatDugmesi = (
    <button className="ikon-dugme kucuk dolgu" aria-label="Kapat" onClick={kapat}>
      <Ikon ad="kapat" boyut={16} />
    </button>
  );
  const islemDugmesi = (d: Duyuru) => (
    <button className="ikon-dugme kucuk" aria-label="Duyuru işlemleri" title="Duyuru işlemleri" onClick={(e) => menuAc(d, e)}>
      <Ikon ad="diger" boyut={18} />
    </button>
  );

  let govde: ReactNode;
  if (ekran.t === 'yaz')
    govde = (
      <DuyuruYaz
        ben={ben}
        yenile={yenile}
        geri={() => setEkran({ t: 'liste' })}
        kapat={kapat}
        yayinlandi={(m) => {
          setSekme('giden');
          setArama(null);
          setBilgi(m);
          setEkran({ t: 'liste' });
        }}
      />
    );
  else if (ekran.t === 'okuma' && acik)
    govde = (
      <OkumaDurumu
        d={acik}
        geri={() => setEkran(ekran.detaydan ? { t: 'detay', id: acik.id } : { t: 'liste' })}
        geriYazi={ekran.detaydan ? 'Duyuru' : 'Gönderdiklerim'}
        kapatDugmesi={kapatDugmesi}
        hatirlat={() => setHatirlatilacak(acik)}
        bilgi={bilgi}
      />
    );
  else if (ekran.t === 'detay' && acik) {
    const d = acik;
    const dz = duzenlenen?.id === d.id ? duzenlenen : null;
    const dzMetin = dz ? baslikliMetin(dz.baslik, dz.govde) : '';
    govde = (
      <div className="duyuru-ekran">
        <div className="duyuru-ust-cubuk">
          <button className="duyuru-geri" onClick={() => setEkran({ t: 'liste' })}>
            <Ikon ad="geri" boyut={18} />
            {d.benim ? 'Gönderdiklerim' : 'Duyurular'}
          </button>
          {(d.yonetir || d.benim) && islemDugmesi(d)}
          {kapatDugmesi}
        </div>
        <div className="duyuru-ekran-govde">
          {hata && <HataKutusu metin={hata} />}
          {bilgi && <p className="kutu bilgi">{bilgi}</p>}
          <DuyuruIcerik
            d={d}
            dosyaKaydet={(f) => void calistir(api.duyuruDosyaKaydet(f.id, f.ad))}
            oyla={(sec) => void calistir(api.duyuruOy(d.id, sec))}
            govde={
              dz && (
                <div className="duyuru-duzenle">
                  <input
                    className="girdi"
                    aria-label="Başlık"
                    placeholder="Başlık (isteğe bağlı)"
                    maxLength={DUYURU_BASLIK_UST}
                    value={dz.baslik}
                    onChange={(e) => setDuzenlenen({ ...dz, baslik: e.target.value })}
                  />
                  <MetinAlani
                    deger={dz.govde}
                    setDeger={(g) => setDuzenlenen({ ...dz, govde: g })}
                    yerTutucu="Duyuru metni"
                    satir={8}
                    uzunluk={dzMetin.length}
                  />
                  {d.onay && <span className="alt-yazi sarili">Metin değişince verilmiş “Okudum” onayları sıfırlanır; herkes yeniden onaylar.</span>}
                  <div className="dugmeler">
                    <button className="dugme kucuk ikincil" onClick={() => setDuzenlenen(null)}>
                      Vazgeç
                    </button>
                    <button
                      className="dugme kucuk"
                      disabled={!dzMetin || dzMetin.length > DUYURU_UST}
                      onClick={() => void calistir(api.duyuruDuzenle(d.id, dzMetin).then(() => setDuzenlenen(null)))}
                    >
                      Kaydet
                    </button>
                  </div>
                </div>
              )
            }
          />
          {d.yonetir && !dz && <YonetimOzeti d={d} okuma={() => okumaAc(d, true)} />}
        </div>
        {d.onay && !d.benim && !d.okundu && (
          <div className="duyuru-ekran-alt">
            <span>{`${tamAd(d.yazan)} okuduğunuzu onaylamanızı istiyor.`}</span>
            <button className="dugme" onClick={() => void calistir(api.duyuruOkudum(d.id))}>
              Okudum
            </button>
          </div>
        )}
      </div>
    );
  } else {
    // Liste: gelenler (süzgeç ve aramayla) ya da gönderdiklerim.
    const giden = sekmeli && sekme === 'giden';
    const q = arama ? katla(arama.trim()) : '';
    const gorunen = (giden ? gidenler : gelenler).filter(
      (d) =>
        (giden ||
          suzgec === 'tumu' ||
          (suzgec === 'okunmamis' && !d.okundu) ||
          (suzgec === 'onay' && d.onay && !d.okundu) ||
          (suzgec === 'sabit' && d.sabit)) &&
        (!q || katla(`${d.metin} ${tamAd(d.yazan)} ${d.yazan.vakif} ${kimeYazi(d)}`).includes(q)),
    );
    const bolumler = giden ? gidenBolumleri(gorunen) : gelenBolumleri(gorunen);
    const ozet =
      liste.length === 0
        ? 'Yönetimden ve müdürünüzden'
        : [okunmamis ? `${okunmamis} okunmamış` : 'Hepsi okundu', onayBekleyen ? `${onayBekleyen} onay bekliyor` : ''].filter(Boolean).join(' · ');
    const suzgecDugmesi = (s: Suzgec, ad: string, sayi?: number) => (
      <button key={s} type="button" role="radio" className="suzgec" aria-checked={suzgec === s} onClick={() => setSuzgec(s)}>
        {ad}
        {!!sayi && <span className="rozet">{sayi}</span>}
      </button>
    );
    govde = (
      <>
        <div className="panel-tutamak" />
        <div className="yonetim-baslik">
          <span className="bilgi-ikon renk-vurgu">
            <Ikon ad="duyuru" boyut={20} />
          </span>
          <div className="satir-orta">
            <div className="profil-ad">Duyurular</div>
            <div className="alt-yazi">{ozet}</div>
          </div>
          {yazar && (
            <button className="dugme kucuk yeni-duyuru" onClick={() => (setHata(''), setBilgi(''), setEkran({ t: 'yaz' }))}>
              <Ikon ad={taslakVar(ben.id) ? 'kalem' : 'arti'} boyut={16} />
              {taslakVar(ben.id) ? 'Taslağa dön' : 'Yeni duyuru'}
            </button>
          )}
          <button
            className="ikon-dugme kucuk"
            aria-label="Duyurularda ara"
            aria-pressed={arama !== null}
            title="Duyurularda ara"
            onClick={() => setArama(arama === null ? '' : null)}
          >
            <Ikon ad="ara" boyut={18} />
          </button>
          {kapatDugmesi}
        </div>

        {sekmeli && (
          <div className="bolumlu" role="tablist" aria-label="Duyurular">
            <button role="tab" aria-selected={!giden} onClick={() => setSekme('gelen')}>
              {okunmamis ? `Gelenler · ${okunmamis} yeni` : 'Gelenler'}
            </button>
            <button role="tab" aria-selected={giden} onClick={() => setSekme('giden')}>
              {gidenler.length ? `Gönderdiklerim · ${gidenler.length}` : 'Gönderdiklerim'}
            </button>
          </div>
        )}
        {arama !== null ? (
          <label className="arama-alani cerceveli duyuru-arama">
            <Ikon ad="ara" boyut={16} />
            <input
              autoFocus
              placeholder="Başlık, metin ya da yazan"
              value={arama}
              onChange={(e) => setArama(e.target.value)}
              aria-label="Duyurularda ara"
            />
          </label>
        ) : (
          !giden &&
          gelenler.length > 0 && (
            <div className="suzgecler" role="radiogroup" aria-label="Göster">
              {suzgecDugmesi('tumu', 'Tümü')}
              {suzgecDugmesi('okunmamis', 'Okunmamış', okunmamis)}
              {(onayBekleyen > 0 || suzgec === 'onay') && suzgecDugmesi('onay', 'Onay bekliyor', onayBekleyen)}
              {(gelenler.some((d) => d.sabit) || suzgec === 'sabit') && suzgecDugmesi('sabit', 'Sabit')}
            </div>
          )
        )}

        <div className="yonetim-govde duyuru-liste">
          {hata && <HataKutusu metin={hata} />}
          {bilgi && <p className="kutu bilgi">{bilgi}</p>}
          {gorunen.length === 0 && tazelendi && (
            <div className="duyuru-bos">
              <Ikon ad={q ? 'ara' : 'duyuru'} boyut={28} />
              <span>
                {q
                  ? 'Aramaya uyan duyuru yok.'
                  : giden
                    ? 'Henüz duyuru göndermediniz.'
                    : suzgec === 'okunmamis'
                      ? 'Okunmamış duyuru yok.'
                      : suzgec === 'onay'
                        ? 'Onayınızı bekleyen duyuru yok.'
                        : suzgec === 'sabit'
                          ? 'Sabitlenmiş duyuru yok.'
                          : 'Henüz duyuru yok.'}
              </span>
              {giden && !q && (
                <button className="dugme kucuk" onClick={() => setEkran({ t: 'yaz' })}>
                  {taslakVar(ben.id) ? 'Taslağa dön' : 'Yeni duyuru'}
                </button>
              )}
            </div>
          )}
          {bolumler.map(([ad, l], i) => (
            <section key={ad} className="duyuru-bolum" aria-label={ad}>
              <h4>
                {ad}
                {i === 0 && !giden && topluOkunur && (
                  <button className="baglanti-dugme" onClick={() => void calistir(api.duyuruOkundu())}>
                    Tümünü okundu say
                  </button>
                )}
              </h4>
              {l.map((d) =>
                giden ? (
                  <GidenKart key={d.id} d={d} ac={() => ac(d)} okuma={() => okumaAc(d, false)} islem={islemDugmesi(d)} />
                ) : (
                  <DuyuruSatiri key={d.id} d={d} ac={() => ac(d)} />
                ),
              )}
            </section>
          ))}
          <p className="not duyuru-not">Duyurular ve ekleri, mesajlardan farklı olarak uçtan uca şifreli değildir; Köprü sunucusunda saklanır.</p>
        </div>
      </>
    );
  }

  const m = menu?.d;
  return (
    <div className="perde alt" onClick={kapat}>
      <div className="panel yonetim duyuru-panel" role="dialog" aria-label="Duyurular" onClick={(e) => e.stopPropagation()}>
        {govde}
      </div>
      {/* Menüye tıklamak perdeye ulaşıp paneli kapatmasın. */}
      {menu && m && (
        <div onClick={(e) => e.stopPropagation()}>
          <BaglamMenusu x={menu.x} y={menu.y} kapat={menuKapat}>
            {!m.yayin && m.yonetir && (
              <button role="menuitem" className="menu-oge" onClick={() => okumaAc(m, ekran.t === 'detay')}>
                <Ikon ad="kisiler" boyut={17} />
                {m.onay ? 'Kim onayladı' : 'Kim okudu'}
              </button>
            )}
            {hatirlatilabilir(m) && (
              <button role="menuitem" className="menu-oge" onClick={() => setHatirlatilacak(m)}>
                <Ikon ad="zil" boyut={17} />
                Okumayanlara hatırlat
              </button>
            )}
            {m.benim && m.yonetir && (
              <button role="menuitem" className="menu-oge" onClick={() => duzenle(m)}>
                <Ikon ad="kalem" boyut={17} />
                Düzenle
              </button>
            )}
            {m.yonetir && (
              <>
                <button role="menuitem" className="menu-oge" onClick={() => setSuresi(m)}>
                  <Ikon ad="saat" boyut={17} />
                  Süreyi değiştir…
                </button>
                <button role="menuitem" className="menu-oge" onClick={() => void calistir(api.duyuruSabitle(m.id, !m.sabit))}>
                  <Ikon ad="raptiye" boyut={17} />
                  {m.sabit ? 'Sabitlemeyi kaldır' : 'Başa sabitle'}
                </button>
                <div className="menu-ayrac" />
              </>
            )}
            <button role="menuitem" className="menu-oge tehlike" onClick={() => setSilinecek(m)}>
              <Ikon ad="cop" boyut={17} />
              Kaldır
            </button>
          </BaglamMenusu>
        </div>
      )}
      {suresi && <SureDegistir d={suresi} kapat={sureKapat} yenile={yenile} />}
      {hatirlatilacak && (
        <Onay
          ikon="zil"
          baslik="Okumayanlara hatırlatılsın mı?"
          onayMetni="Hatırlat"
          onayla={() =>
            api.duyuruHatirlat(hatirlatilacak.id).then((n) => {
              setBilgi(n > 0 ? `Hatırlatma ${sayiYaz(n)} kişiye gönderildi.` : 'Okumayan kalmamış; hatırlatma gönderilmedi.');
              return yenile();
            })
          }
          kapat={hatirlatKapat}
        >
          {`Duyuruyu henüz okumamış ${sayiYaz((hatirlatilacak.hedef_sayisi ?? 0) - (hatirlatilacak.okuyan ?? 0))} kişiye yeniden bildirim gider. Bir sonraki hatırlatma ${DUYURU_HATIRLATMA_SAAT} saat sonra gönderilebilir.`}
        </Onay>
      )}
      {silinecek && (
        <Onay
          ikon="cop"
          tehlike
          baslik="Duyuru kaldırılsın mı?"
          onayMetni="Kaldır"
          onayla={() => api.duyuruSil(silinecek.id).then(yenile, (e) => setHata(hataMetni(e)))}
          kapat={silKapat}
        >
          Duyuru, ekleri ve anket sonuçlarıyla birlikte herkesin listesinden kalkar. Geri alınamaz.
        </Onay>
      )}
    </div>
  );
}

/** Gelenler: sabitlenenler başta, sonra yayın gününe göre bugün, bu hafta, daha önce. */
function gelenBolumleri(l: Duyuru[]): [string, Duyuru[]][] {
  const bugun = new Date();
  const b: [string, Duyuru[]][] = [
    ['Sabitlenen', []],
    ['Bugün', []],
    ['Bu hafta', []],
    ['Daha önce', []],
  ];
  for (const d of l) {
    const fark = gunFarki(new Date(d.zaman), bugun);
    b[d.sabit ? 0 : fark <= 0 ? 1 : fark < 7 ? 2 : 3]![1].push(d);
  }
  return b.filter(([, x]) => x.length > 0);
}
/** Gönderdiklerim: zamanlananlar başta, sonra yayındakiler. */
function gidenBolumleri(l: Duyuru[]): [string, Duyuru[]][] {
  const b: [string, Duyuru[]][] = [
    ['Zamanlanan', l.filter((d) => d.yayin)],
    ['Yayında', l.filter((d) => !d.yayin)],
  ];
  return b.filter(([, x]) => x.length > 0);
}

/** Okuyan oranı çubuğu: "1.912 kişi okudu / 2.480 · %77". Onay istenen duyuruda "onayladı". */
function OkumaCubugu({ d }: { d: Duyuru }) {
  const hedef = d.hedef_sayisi ?? 0;
  const okuyan = Math.min(d.okuyan ?? 0, hedef);
  const oran = hedef ? Math.round((okuyan / hedef) * 100) : 0;
  return (
    <span className="okuma-cubugu">
      <span className="okuma-cubugu-yazi">
        <b>{sayiYaz(okuyan)}</b>
        {` kişi ${d.onay ? 'onayladı' : 'okudu'}`}
        <span>{` / ${sayiYaz(hedef)} kişiden · %${oran}`}</span>
      </span>
      <span className="okuma-orani" aria-hidden="true">
        <span style={{ width: `${oran}%` }} />
      </span>
    </span>
  );
}

/** Gönderdiklerim kartı: başlık, kime, okuma oranı ya da zamanlandığı an; okumayanlar ve işlemler. Yetkisi kalmamış yazan sayıları görmez. */
function GidenKart({ d, ac, okuma, islem }: { d: Duyuru; ac: () => void; okuma: () => void; islem: ReactNode }) {
  const { baslik, govde } = baslikAyir(d.metin);
  const hedef = d.hedef_sayisi ?? 0;
  const okumayan = Math.max(0, hedef - (d.okuyan ?? 0));
  const kalan = kalanGun(d);
  return (
    <div className={`duyuru-giden ${d.yayin ? 'zamanli' : ''}`}>
      <button type="button" className="duyuru-giden-ac" onClick={ac}>
        <span className="duyuru-satir-ust">
          {d.sabit && <Ikon ad="raptiye" boyut={14} />}
          {d.yayin ? (
            <Cip ikon="saat" tur="zamanli">{`Zamanlandı · ${zamanEtiketi(new Date(d.yayin), new Date())}`}</Cip>
          ) : (
            <span className="satir-bilgi">{zamanKisa(d.zaman)}</span>
          )}
          {d.onemli && <span className="duyuru-onemli">Önemli</span>}
        </span>
        <span className={`duyuru-satir-baslik ${baslik ? '' : 'uzun'}`}>{baslik ?? duzMetin(govde)}</span>
        <span className="satir-bilgi">{d.yonetir ? `${kimeYazi(d)} · ${sayiYaz(hedef)} kişi${d.yayin ? 'ye gidecek' : ''}` : kimeYazi(d)}</span>
        {!d.yonetir && (
          <span className="satir-bilgi sarili">
            {`Bu kitleye duyuru yetkiniz kalmadı; ${d.yayin ? 'duyuru yayınlanmayacak' : 'duyuruyu yalnızca kaldırabilirsiniz'}.`}
          </span>
        )}
        {!d.yayin && d.yonetir && <OkumaCubugu d={d} />}
      </button>
      <div className="duyuru-giden-alt">
        {!d.yayin && (
          <Cip ikon="saat" tur={kalan <= 1 ? 'uyari' : undefined}>
            {kalanYazi(kalan)}
          </Cip>
        )}
        {!d.yayin && okumayan > 0 && (
          <button className="baglanti-dugme" onClick={okuma}>
            {`${d.onay ? 'Onaylamayanlar' : 'Okumayanlar'} · ${sayiYaz(okumayan)}`}
          </button>
        )}
        {!d.yayin && okumayan === 0 && hedef > 0 && (
          <button className="baglanti-dugme" onClick={okuma}>
            {d.onay ? 'Herkes onayladı' : 'Herkes okudu'}
          </button>
        )}
        <span className="bosluk" />
        {islem}
      </div>
      {!d.yayin && d.hatirlatildi && <span className="satir-bilgi sarili">{hatirlatmaYazi(d)}</span>}
    </div>
  );
}

/** Açık duyurunun altında, yönetebilene: okuma oranı ve "Kim okudu"; zamanlanmışta kaç kişiye gideceği. */
function YonetimOzeti({ d, okuma }: { d: Duyuru; okuma: () => void }) {
  if (d.yayin)
    return (
      <div className="duyuru-yonetim">
        <span className="satir-bilgi sarili">{`Yayın zamanı gelince ${sayiYaz(d.hedef_sayisi ?? 0)} kişiye bildirilir. O zamana dek yalnızca siz görürsünüz.`}</span>
      </div>
    );
  return (
    <button type="button" className="duyuru-yonetim tiklanir" onClick={okuma}>
      <OkumaCubugu d={d} />
      <span className="duyuru-yonetim-git">
        {d.onay ? 'Kim onayladı' : 'Kim okudu'}
        <Ikon ad="sag" boyut={16} />
      </span>
    </button>
  );
}

/**
 * Okuma durumu (yazana ve duyuruyu yönetebilen yöneticiye): okuyan ve okumayan sayısı, anket sonuçları, kişiler;
 * okumayanlara hatırlatma.
 */
function OkumaDurumu({
  d,
  geri,
  geriYazi,
  kapatDugmesi,
  hatirlat,
  bilgi,
}: {
  d: Duyuru;
  geri: () => void;
  geriYazi: string;
  kapatDugmesi: ReactNode;
  hatirlat: () => void;
  bilgi: string;
}) {
  const [okuma, setOkuma] = useState<DuyuruOkuma | null>(null);
  const [hata, setHata] = useState('');
  const [sekme, setSekme] = useState<'okumadi' | 'okudu'>('okumadi');
  const [q, setQ] = useState('');
  // Okuyan sayısı değişince (biri okudu, hatırlatıldı) liste yeniden alınır.
  useEffect(() => {
    api.duyuruOkuma(d.id).then(setOkuma, (e) => setHata(hataMetni(e)));
  }, [d.id, d.okuyan]);
  const { baslik, govde } = baslikAyir(d.metin);
  const okudu = d.onay ? 'Onayladı' : 'Okudu';
  const okumadi = d.onay ? 'Onaylamadı' : 'Okumadı';
  const okumayanSayisi = okuma?.okumayan_sayisi ?? 0;
  const kisiler: {
    ad: string;
    soyad: string;
    unvan: string;
    vakif: string;
    zaman?: string;
  }[] = (sekme === 'okudu' ? okuma?.okuyanlar : okuma?.okumayanlar) ?? [];
  const aranan = katla(q.trim());
  const gorunen = aranan ? kisiler.filter((k) => katla(`${tamAd(k)} ${k.vakif} ${k.unvan}`).includes(aranan)) : kisiler;
  return (
    <div className="duyuru-ekran">
      <div className="duyuru-ust-cubuk">
        <button className="duyuru-geri" onClick={geri}>
          <Ikon ad="geri" boyut={18} />
          {geriYazi}
        </button>
        {kapatDugmesi}
      </div>
      <div className="duyuru-ekran-govde">
        <div className="okuma-baslik">
          <h2>{d.onay ? 'Kim onayladı' : 'Kim okudu'}</h2>
          <span className="satir-bilgi">{baslik ?? duzMetin(govde)}</span>
          <span className="satir-bilgi">{`${kimeYazi(d)} · ${sayiYaz(d.hedef_sayisi ?? 0)} kişi · ${kalanYazi(kalanGun(d))}`}</span>
        </div>
        {hata && <HataKutusu metin={hata} />}
        {bilgi && <p className="kutu bilgi">{bilgi}</p>}
        {okuma && (
          <>
            <div className="okuma-kutular">
              <div className="okuma-kutu okudu">
                <b>{sayiYaz(okuma.okuyanlar.length)}</b>
                <span>{okudu.toLocaleLowerCase('tr-TR')}</span>
              </div>
              <div className="okuma-kutu okumadi">
                <b>{sayiYaz(okumayanSayisi)}</b>
                <span>{okumadi.toLocaleLowerCase('tr-TR')}</span>
              </div>
            </div>
            {d.anket && (
              <>
                <h4>Anket</h4>
                <Anket d={d} oyla={() => {}} salt />
              </>
            )}
            <div className="bolumlu" role="tablist" aria-label="Kişiler">
              <button role="tab" aria-selected={sekme === 'okumadi'} onClick={() => setSekme('okumadi')}>
                {`${okumadi} · ${sayiYaz(okumayanSayisi)}`}
              </button>
              <button role="tab" aria-selected={sekme === 'okudu'} onClick={() => setSekme('okudu')}>
                {`${okudu} · ${sayiYaz(okuma.okuyanlar.length)}`}
              </button>
            </div>
            {kisiler.length > 12 && (
              <label className="arama-alani cerceveli">
                <Ikon ad="ara" boyut={16} />
                <input placeholder="Ad, vakıf ya da ünvan" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Kişilerde ara" />
              </label>
            )}
            <div className="okuma-kisiler">
              {gorunen.map((k, i) => (
                <div key={i} className="okuma-kisi">
                  <Avatar kisi={{ id: i + 1, ad: k.ad, soyad: k.soyad }} boyut={36} />
                  <span className="satir-orta">
                    <span className="satir-ad">{tamAd(k)}</span>
                    <span className="satir-bilgi">{`${k.unvan} · ${sydv(k.vakif)}`}</span>
                  </span>
                  {k.zaman && <span className="satir-zaman">{zamanKisa(k.zaman)}</span>}
                </div>
              ))}
              {gorunen.length === 0 && (
                <p className="not">
                  {aranan ? 'Aramaya uyan kişi yok.' : sekme === 'okumadi' ? `Herkes ${okudu.toLocaleLowerCase('tr-TR')}.` : 'Henüz kimse yok.'}
                </p>
              )}
              {sekme === 'okumadi' && !aranan && okumayanSayisi > okuma.okumayanlar.length && (
                <p className="not">{`İlk ${sayiYaz(okuma.okumayanlar.length)} kişi gösteriliyor.`}</p>
              )}
            </div>
          </>
        )}
      </div>
      {okumayanSayisi > 0 && (
        <div className="duyuru-ekran-alt dikey">
          {hatirlatilabilir(d) ? (
            <>
              <button className="dugme" onClick={hatirlat}>
                <Ikon ad="zil" boyut={17} />
                {`${sayiYaz(okumayanSayisi)} kişiye hatırlat`}
              </button>
              <span className="alt-yazi">{`Yalnızca ${d.onay ? 'onaylamayanlara' : 'okumayanlara'} bildirim gider. ${DUYURU_HATIRLATMA_SAAT} saatte bir gönderilebilir.`}</span>
            </>
          ) : (
            <span className="alt-yazi sarili">{hatirlatmaYazi(d)}</span>
          )}
        </div>
      )}
    </div>
  );
}

/** Yayındaki (ya da zamanlanmış) duyurunun süresini değiştirir: yazan ve yönetebilen. */
function SureDegistir({ d, kapat, yenile }: { d: Duyuru; kapat: () => void; yenile: () => Promise<unknown> }) {
  const baz = d.yayin ? new Date(d.yayin) : new Date();
  const [sure, setSure] = useState<Sure>(() => {
    const kalan = gunFarki(baz, duyuruSonGunu(d.bitis));
    return kalan >= 1 && kalan <= DUYURU_EN_UZUN_GUN ? { tarih: tarihGirdisi(gunSonra(baz, kalan)) } : { gun: DUYURU_VARSAYILAN_GUN };
  });
  const [hata, setHata] = useState('');
  const [bekle, setBekle] = useState(false);
  const gun = sureGunu(sure, baz);
  async function kaydet() {
    if (gun === null) return;
    setBekle(true);
    setHata('');
    try {
      await api.duyuruBitis(d.id, gun);
      await yenile();
      kapat();
    } catch (e) {
      setHata(hataMetni(e));
    } finally {
      setBekle(false);
    }
  }
  return (
    <Pencerecik baslik="Süreyi değiştir" kapat={kapat}>
      <p className="not">{d.yayin ? 'Süre yayın gününden sayılır.' : 'Süre bugünden sayılır.'}</p>
      <SureSecici sure={sure} setSure={setSure} baz={baz} />
      {hata && <HataKutusu metin={hata} />}
      <div className="dugmeler">
        <button className="dugme ikincil" onClick={kapat}>
          Vazgeç
        </button>
        <button className="dugme" disabled={bekle || gun === null} onClick={() => void kaydet()}>
          Kaydet
        </button>
      </div>
    </Pencerecik>
  );
}
