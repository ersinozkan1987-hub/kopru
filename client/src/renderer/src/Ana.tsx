import { useCallback, useEffect, useRef, useState } from 'react';
import { CIHAZ_UST, DERECE, DURUM_ADI, DURUMLAR, KOSUL_SURUM, yetkiDerecesi, type Durum } from '@sydv/shared';
import type { CihazIstegi, Duyuru, YonetimOzeti } from '@sydv/shared';
import { DUYURU_GECIKME_UST, okunmamisDuyurular, okunmamisUygula, vakifYetkilisi, type Ben, type KisiListesi as Liste, type Olay, type YeniSurum } from '../../ortak';
import { vadesiGelenler, type Hatirlatici } from '../../hatirlatma';
import { api, hataMetni } from './api';
import { Ikon } from './Ikon';
import { Avatar, KaldirOnayi, KapatOnayi, MetinKabul, Onay, tamAd, vakifSatiri } from './ortak';
import { PinPenceresi } from './Pin';
import { Ayarlar, Bilgisayarlarim, YARDIM_ADRESI } from './Ayarlar';
import { Yonetim } from './Yonetim';
import { Yonetici } from './Yonetici';
import { KisiListesi } from './KisiListesi';
import { Arama } from './Arama';
import { Duyurular } from './Duyurular';
import { tekUcus } from './duyuruYenileme';
import { Yoneticiler } from './Yoneticiler';
import { KvkkBasvurum, KvkkYonetim } from './Kvkk';

/** Listedeki eylemleri çalıştırır; hata olursa ana pencerenin üstünde gösterilir. */
export type Islem = (f: () => Promise<unknown>) => () => void;

export function Ana() {
  const [ben, setBen] = useState<Ben | null>(null);
  const [liste, setListe] = useState<Liste>({ kisiler: [], gruplar: [], eskiGruplar: [], sohbetler: [], okunmamis: {}, ozetler: {}, tumu: [], sessiz: [] });
  const [bagli, setBagli] = useState(true);
  const [q, setQ] = useState('');
  const [hata, setHata] = useState('');
  const [ayarlar, setAyarlar] = useState(false);
  const [onay, setOnay] = useState<'kaldir' | 'kapat' | null>(null);
  const [istekler, setIstekler] = useState<CihazIstegi[]>([]);
  // Hesaba başka yerden eklenen bilgisayarlar: kullanıcı "tanıyorum" diyene ya da oturumunu kapatana kadar uyarı durur.
  const [yeniCihazlar, setYeniCihazlar] = useState<number[]>([]);
  const [bilgisayarlar, setBilgisayarlar] = useState(false);
  // Müdürde ve vakıf sorumlusunda: vakıf yönetimi özeti (bekleyen başvuru sayısı ana ekranda da görünür).
  const [ozet, setOzet] = useState<YonetimOzeti | null>(null);
  const [yonetim, setYonetim] = useState(false);
  const mudur = vakifYetkilisi(ben);
  const ozetYenile = useCallback(() => api.yonetim().then(setOzet), []);
  useEffect(() => {
    if (!mudur) return (setOzet(null), setYonetim(false));
    void ozetYenile().catch(() => {});
    return api.olay((o) => o.t === 'yonetim' && void ozetYenile().catch(() => {}));
  }, [mudur, ozetYenile]);
  // Köprü yöneticisinde: müdürü olmayan vakıflarda karar bekleyen başvuru sayısı.
  const [yoneticiBekleyen, setYoneticiBekleyen] = useState(0);
  const [yoneticiPaneli, setYoneticiPaneli] = useState(false);
  const yonetici = !!ben?.yetki?.uyelik;
  const [yoneticilerPaneli, setYoneticilerPaneli] = useState(false);
  // Kişisel veri başvurusu: üyenin kendi başvuruları ya da (kurucuda) bütün başvurular.
  const [kvkk, setKvkk] = useState<'basvuru' | 'yonetim' | null>(null);
  const bekleyenYenile = useCallback(
    () =>
      void api
        .yoneticiVakiflar('')
        .then((l) => setYoneticiBekleyen(l.bekleyen))
        .catch(() => {}),
    [],
  );
  useEffect(() => {
    if (!yonetici) return (setYoneticiBekleyen(0), setYoneticiPaneli(false));
    bekleyenYenile();
    return api.olay((o) => (o.t === 'yonetim' || (o.t === 'baglanti' && o.bagli)) && bekleyenYenile());
  }, [yonetici, bekleyenYenile]);
  // Sunucu yalnızca yeni başvuruyu duyurur; geri çekilen ya da süresi dolan başvuru sayıdan sessizce düşer. Bu yüzden
  // sayılar pencere öne gelince ve yönetim ya da ayarlar paneli açılıp kapanınca da tazelenir: şerit eski sayıyı göstermesin.
  useEffect(() => {
    const tazele = () => {
      if (yonetici) bekleyenYenile();
      if (mudur) void ozetYenile().catch(() => {});
    };
    tazele();
    window.addEventListener('focus', tazele);
    return () => window.removeEventListener('focus', tazele);
  }, [yonetici, mudur, bekleyenYenile, ozetYenile, yoneticiPaneli, yonetim, ayarlar]);
  // Duyurular: liste pencere kurulunca, yeniden bağlanınca ve duyuru paneli açıkken alınır. Panel kapalıyken gelen olay
  // yalnızca okunmamışları değiştirir (olay bunu taşır), liste istenmez: herkese giden bir duyuruda bütün programlar aynı
  // anda sunucuya yüklenmesin. Okunmamışlar ana ekranda zilde ve şeritte gösterilir.
  const [duyurular, setDuyurular] = useState<Duyuru[]>([]);
  const [okunmamisDuyuru, setOkunmamisDuyuru] = useState(() => okunmamisDuyurular([]));
  const [duyuruPaneli, setDuyuruPaneli] = useState(false);
  const duyuruPaneliAcik = useRef(false);
  useEffect(() => {
    duyuruPaneliAcik.current = duyuruPaneli;
  }, [duyuruPaneli]);
  const [duyuruYenile] = useState(() =>
    tekUcus(async () => {
      const l = await api.duyurular();
      setDuyurular(l);
      setOkunmamisDuyuru(okunmamisDuyurular(l));
    }),
  );
  useEffect(() => {
    let bekleyen: ReturnType<typeof setTimeout> | undefined;
    const yenile = () => void duyuruYenile().catch(() => {});
    yenile();
    const birak = api.olay((o) => {
      if (o.t === 'duyuru') {
        setOkunmamisDuyuru((s) => okunmamisUygula(s, o));
        // Panel kapalıyken liste istenmez; ama yoldaki bir yanıt bu değişiklikten eski olabilir, o zaman yinelenir.
        if (duyuruPaneliAcik.current) yenile();
        else duyuruYenile.suruyorsaYine();
      } else if (o.t === 'baglanti' && o.bagli) {
        // Kopukken olaylar kaçmış olabilir: liste baştan alınır. Sunucu yeniden başladığında bütün programlar aynı anda
        // istemesin diye rastgele bir süre beklenir; panel açıksa kişi listeye bakıyordur, beklenmez.
        if (duyuruPaneliAcik.current) yenile();
        else bekleyen ??= setTimeout(() => ((bekleyen = undefined), yenile()), Math.random() * DUYURU_GECIKME_UST);
      }
    });
    return () => (birak(), clearTimeout(bekleyen));
  }, [duyuruYenile]);
  const yeniDuyuru = okunmamisDuyuru.size;
  // Hatırlatıcılar: ana süreç her değişiklikte ve birinin zamanı gelince haber verir; sayı o anda yeniden hesaplanır.
  const [hatirlaticilar, setHatirlaticilar] = useState<Hatirlatici[]>([]);
  useEffect(() => {
    const yenile = () => void api.hatirlaticilar().then(setHatirlaticilar, () => {});
    yenile();
    return api.olay((o) => o.t === 'hatirlaticilar' && yenile());
  }, []);
  const zamaniGelen = vadesiGelenler(hatirlaticilar, Date.now()).length;
  const onayKapat = useCallback(() => setOnay(null), []);
  const aramaRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    // Yanıt ile olayın geliş sırası garanti değildir: yanıt yoldayken gelen olay daha yenidir, ilk okuma üstüne yazmaz.
    // İlk girişte ekran bağlantıdan önce açılır; geciken boş profil yanıtı, olayla gelen profili (ve Ayarlar'ı) siliyordu.
    const gelen = new Set<Olay['t']>();
    const ilk =
      <T,>(olay: Olay['t'], yaz: (v: T) => void) =>
      (v: T) =>
        void (gelen.has(olay) || yaz(v));
    void api.ben().then(ilk('ben', setBen));
    void api.kisiler().then(ilk('kisiler', setListe));
    // Kilit açılınca pencere yeniden kurulur; bağlantı o sırada zaten açık ya da kopuk olabilir.
    void api.bagli().then(ilk('baglanti', setBagli));
    void api
      .cihazIstekleri()
      .then(ilk('cihaz_istekleri', setIstekler))
      .catch(() => {});
    void api
      .yeniCihazlar()
      .then(ilk('yeni_cihazlar', setYeniCihazlar))
      .catch(() => {});
    return api.olay((o) => {
      gelen.add(o.t);
      if (o.t === 'ben') setBen(o.ben);
      if (o.t === 'kisiler') setListe(o);
      if (o.t === 'baglanti') setBagli(o.bagli);
      if (o.t === 'kapat_sor') {
        setAyarlar(false);
        setOnay('kapat');
      }
      if (o.t === 'cihaz_istekleri') setIstekler(o.liste);
      if (o.t === 'yeni_cihazlar') setYeniCihazlar(o.liste);
    });
  }, []);

  const okunmamisToplam = Object.values(liste.okunmamis).reduce((t, n) => t + n, 0);

  const islem: Islem = (f) => () => {
    setHata('');
    f().catch((e) => setHata(hataMetni(e)));
  };

  return (
    <div className="ana">
      <div className="ust">{ben && <Profil ben={ben} ayarlariAc={() => setAyarlar(true)} />}</div>
      <YeniSurumSeridi />

      <div className="arama">
        <label className="arama-alani">
          <Ikon ad="ara" />
          <span className="gizli-etiket">Kişi ya da vakıf ara</span>
          <input
            ref={aramaRef}
            placeholder="Kişi ya da vakıf ara"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => e.key === 'Escape' && setQ('')}
          />
          {q && (
            <button className="ikon-dugme kucuk dolgu" aria-label="Aramayı temizle" onClick={() => (setQ(''), aramaRef.current?.focus())}>
              <Ikon ad="kapat" boyut={14} />
            </button>
          )}
        </label>
        <button className="ikon-dugme dolgu duyuru-dugme" aria-label="Duyurular" title="Duyurular" onClick={() => setDuyuruPaneli(true)}>
          <Ikon ad="duyuru" boyut={20} />
          {yeniDuyuru > 0 && <span className="rozet">{yeniDuyuru}</span>}
        </button>
        <button className="ikon-dugme dolgu duyuru-dugme" aria-label="Hatırlatıcılar" title="Hatırlatıcılar" onClick={() => void api.hatirlaticilariAc()}>
          <Ikon ad="zil" boyut={20} />
          {zamaniGelen > 0 && <span className="rozet">{zamaniGelen}</span>}
        </button>
      </div>

      {ben?.durum === 'mesgul' && (
        <div className="bilgi-serit" role="status">
          <Ikon ad="sessiz" boyut={16} />
          Meşgul: mesaj bildirimi ve ses kapalı
        </div>
      )}
      {yeniCihazlar.length > 0 && (
        <button className="okunmamis-serit" onClick={() => setBilgisayarlar(true)}>
          <Ikon ad="uyari" boyut={16} />
          Hesabınıza yeni bir bilgisayar eklendi
          <span className="sag">Göster</span>
        </button>
      )}
      {q && okunmamisToplam > 0 && (
        <button className="okunmamis-serit" onClick={() => setQ('')}>
          <Ikon ad="mesaj" boyut={16} />
          {okunmamisToplam} okunmamış mesaj
          <span className="sag">Göster</span>
        </button>
      )}
      {yeniDuyuru > 0 && (
        <button className="okunmamis-serit" onClick={() => setDuyuruPaneli(true)}>
          <Ikon ad="duyuru" boyut={16} />
          {yeniDuyuru} yeni duyuru
          <span className="sag">Oku</span>
        </button>
      )}
      {zamaniGelen > 0 && (
        <button className="okunmamis-serit" onClick={() => void api.hatirlaticilariAc()}>
          <Ikon ad="zil" boyut={16} />
          {zamaniGelen === 1 ? '1 hatırlatıcının zamanı geldi' : `${zamaniGelen} hatırlatıcının zamanı geldi`}
          <span className="sag">Aç</span>
        </button>
      )}
      {ozet && ozet.basvurular.length > 0 && (
        <button className="okunmamis-serit" onClick={() => setYonetim(true)}>
          <Ikon ad="kisiler" boyut={16} />
          {ozet.basvurular.length} üyelik başvurusu onayınızı bekliyor
          <span className="sag">Göster</span>
        </button>
      )}
      {yoneticiBekleyen > 0 && (
        <button className="okunmamis-serit" onClick={() => setYoneticiPaneli(true)}>
          <Ikon ad="kalkan" boyut={16} />
          {yoneticiBekleyen} başvuru Köprü yönetimini bekliyor
          <span className="sag">Göster</span>
        </button>
      )}
      {!!ben?.kvkk_bekleyen && (
        <button className="okunmamis-serit" onClick={() => setKvkk('yonetim')}>
          <Ikon ad="belge" boyut={16} />
          {ben.kvkk_bekleyen} kişisel veri başvurusu bekliyor
          <span className="sag">Göster</span>
        </button>
      )}
      {!!ben?.kvkk_yanit && (
        <button className="okunmamis-serit" onClick={() => setKvkk('basvuru')}>
          <Ikon ad="belge" boyut={16} />
          Kişisel veri başvurunuz cevaplandı
          <span className="sag">Oku</span>
        </button>
      )}
      {hata && (
        <div className="serit hata" role="alert" style={{ marginTop: 8 }}>
          <Ikon ad="uyari" boyut={15} />
          {hata}
        </div>
      )}

      <div className="liste">
        {q.trim().length >= 2 ? (
          <Arama q={q} islem={islem} benId={ben?.id ?? 0} ozetler={liste.ozetler} sohbetler={liste.sohbetler} />
        ) : (
          <KisiListesi liste={liste} islem={islem} benId={ben?.id ?? 0} />
        )}
      </div>

      <div className="alt-bilgi">
        <span className={`nokta ${bagli ? 'bagli' : 'kopuk'}`} />
        {bagli ? 'Uçtan uca şifreli · Sunucuya bağlı' : 'Sunucuya bağlanılıyor…'}
      </div>

      {ayarlar && ben && (
        <Ayarlar
          ben={ben}
          kapat={() => setAyarlar(false)}
          sor={(n) => (setAyarlar(false), setOnay(n))}
          basvuruSayisi={ozet?.basvurular.length ?? 0}
          yonetimiAc={() => (setAyarlar(false), setYonetim(true))}
          yoneticiBekleyen={yoneticiBekleyen}
          yoneticiyiAc={() => (setAyarlar(false), setYoneticiPaneli(true))}
          yoneticileriAc={() => (setAyarlar(false), setYoneticilerPaneli(true))}
          kvkkAc={(n) => (setAyarlar(false), setKvkk(n))}
        />
      )}
      {bilgisayarlar && <Bilgisayarlarim kapat={() => setBilgisayarlar(false)} />}
      {yoneticiPaneli && (
        <Yonetici kapat={() => setYoneticiPaneli(false)} degisti={() => (bekleyenYenile(), mudur && void ozetYenile().catch(() => {}))} />
      )}
      {yoneticilerPaneli && ben?.yetki && yetkiDerecesi(ben.yetki) >= DERECE.genel && (
        <Yoneticiler derece={yetkiDerecesi(ben.yetki)} kapat={() => setYoneticilerPaneli(false)} />
      )}
      {yonetim && ozet && <Yonetim ozet={ozet} yenile={ozetYenile} kapat={() => setYonetim(false)} benMudur={!!ben?.mudur} />}
      {kvkk === 'basvuru' && <KvkkBasvurum kapat={() => setKvkk(null)} />}
      {kvkk === 'yonetim' && ben?.yetki?.kurucu && <KvkkYonetim kapat={() => setKvkk(null)} />}
      {duyuruPaneli && ben && <Duyurular ben={ben} liste={duyurular} yenile={duyuruYenile} kapat={() => setDuyuruPaneli(false)} />}
      {onay === 'kaldir' && <KaldirOnayi ben={ben} kapat={onayKapat} />}
      {ben?.kosul !== undefined && ben.kosul < KOSUL_SURUM && <MetinKabul guncellendi={ben.kosul > 0} />}
      {istekler[0] && <CihazIstegiOnayi key={istekler[0].id} istek={istekler[0]} kapat={() => setIstekler((l) => l.filter((x) => x.id !== istekler[0]!.id))} />}
      {onay === 'kapat' && <KapatOnayi kapat={onayKapat} />}
    </div>
  );
}

/* ---------- Profil ve durum ---------- */

function Profil({ ben, ayarlariAc }: { ben: Ben; ayarlariAc: () => void }) {
  const [mesaj, setMesaj] = useState(ben.durum_mesaji);
  useEffect(() => setMesaj(ben.durum_mesaji), [ben.durum_mesaji]);

  return (
    <>
      <div className="profil">
        <Avatar kisi={ben} durum={ben.durum} boyut={48} vurgu />
        <div className="profil-bilgi">
          <div className="profil-ad">{tamAd(ben)}</div>
          <div className="alt-yazi iki-satir" title={ben.unvan}>
            {ben.unvan}
          </div>
          <div className="alt-yazi">{vakifSatiri(ben)}</div>
        </div>
        <div className="profil-dugmeler">
          <button className="ikon-dugme dolgu" aria-label="Köprü’yü kilitle" title="Kilitle (PIN ile açılır)" onClick={() => void api.kilitle()}>
            <Ikon ad="kilit" boyut={20} />
          </button>
          <button className="ikon-dugme dolgu" aria-label="Ayarlar" title="Ayarlar" onClick={ayarlariAc}>
            <Ikon ad="ayarlar" boyut={20} />
          </button>
        </div>
      </div>
      <div className="durum-satiri">
        <label className={`durum-secici ${ben.durum}`}>
          <span className="gizli-etiket">Durum</span>
          <span className="nokta" />
          <select value={ben.durum} onChange={(e) => void api.durumAyarla(e.target.value as Durum, mesaj)}>
            {DURUMLAR.map((d) => (
              <option key={d} value={d}>
                {DURUM_ADI[d]}
              </option>
            ))}
          </select>
          <Ikon ad="asagi" boyut={14} />
        </label>
        <label style={{ flex: 1, minWidth: 0, display: 'flex' }}>
          <span className="gizli-etiket">Durum mesajı</span>
          <input
            className="durum-mesaji"
            placeholder="Durum mesajı ekleyin…"
            maxLength={140}
            value={mesaj}
            onChange={(e) => setMesaj(e.target.value)}
            onBlur={() => mesaj !== ben.durum_mesaji && api.durumAyarla(ben.durum, mesaj)}
            onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
          />
        </label>
      </div>
    </>
  );
}

/* ---------- Güncelleme ---------- */

/**
 * Yeni sürüm hazırsa "Şimdi güncelle" (otomatik güncellemeyi beklemeden). Sürüm bu bilgisayara kurulamadıysa program
 * eski sürümle çalışıyordur: şerit bunu söyler, "Yeniden dene" ile kurulum bir kez daha denenir, "Elle kur" kılavuzu
 * açar (kurulum dosyası sayfanın başındaki düğmeyle iner, mevcut kurulumun üzerine kurulur).
 */
function YeniSurumSeridi() {
  const [yeni, setYeni] = useState<YeniSurum | null>(null);
  const [durum, setDurum] = useState('');
  const [hata, setHata] = useState('');
  useEffect(() => {
    void api.yeniSurum().then((y) => setYeni((v) => v ?? y));
    // Açılışta indirilemeyen güncelleme: program açıldı, şerit nedenini söyler.
    void api.guncellemeDurumu().then((d) => d?.durum === 'hata' && setHata('Güncelleme indirilemedi'));
    return api.olay((o) => {
      if (o.t === 'yeni_surum') setYeni({ surum: o.surum, kurulamadi: o.kurulamadi });
      if (o.t !== 'guncelleme') return;
      // Arka plandaki indirme bitince ('hazir') ya da yarıda kalınca ('hata') düğme yeniden kullanılır.
      setHata(o.durum === 'hata' ? 'Güncelleme indirilemedi' : '');
      setDurum(o.durum === 'indiriliyor' ? `İndiriliyor %${o.yuzde}` : o.durum === 'kuruluyor' ? 'Kuruluyor, program yeniden açılacak…' : '');
    });
  }, []);
  if (!yeni) return null;
  return (
    <div className={`surum-serit${yeni.kurulamadi ? ' kurulamadi' : ''}`} role={yeni.kurulamadi ? 'alert' : undefined}>
      <Ikon ad={yeni.kurulamadi ? 'uyari' : 'indir'} boyut={16} />
      <span>
        {hata ||
          (yeni.kurulamadi ? (
            <>
              <b>{yeni.surum}</b> sürümü kurulamadı; Köprü eski sürümle çalışıyor.
            </>
          ) : (
            <>
              Yeni sürüm hazır <b>{yeni.surum}</b>
            </>
          ))}
      </span>
      {yeni.kurulamadi && !durum && (
        <button className="dugme kucuk ikincil" onClick={() => void api.baglantiAc(YARDIM_ADRESI)}>
          Elle kur
        </button>
      )}
      <button
        className="dugme kucuk"
        disabled={!!durum}
        onClick={() => {
          setHata('');
          setDurum('Denetleniyor…');
          // Hata verirse ya da zaten güncelse düğme yeniden kullanılabilir olur.
          api.simdiGuncelle().then(
            (r) => r === 'guncel' && setDurum(''),
            (e) => (setDurum(''), setHata(hataMetni(e))),
          );
        }}
      >
        {durum || (hata || yeni.kurulamadi ? 'Yeniden dene' : 'Şimdi güncelle')}
      </button>
    </div>
  );
}

/* ---------- Ayarlar paneli ---------- */

/**
 * Hesaba yeni bir bilgisayardan giriş isteği. Onaylanırsa o bilgisayar bu bilgisayardaki yazışmaları (şifreli paketle;
 * sunucu açamaz) ve bundan sonraki mesajları alır; bu yüzden kişi kodu o bilgisayardaki ekranla karşılaştırmalı ve onay
 * PIN ister (açık bırakılmış bilgisayardan başkası onaylayamasın). Kişi iki bilgisayarı birlikte mi kullanacağını,
 * yenisine mi taşındığını seçer; taşınmada bu bilgisayardaki oturum, yeni bilgisayar yazışmaları alınca kapanır.
 * Pencere kapatılırsa istek bekler.
 */
function CihazIstegiOnayi({ istek, kapat }: { istek: CihazIstegi; kapat: () => void }) {
  const [tasin, setTasin] = useState(false);
  const [pin, setPin] = useState(false);
  const pinKapat = useCallback(() => setPin(false), []);
  if (pin)
    return (
      <PinPenceresi
        baslik="Girişi onaylamak için PIN"
        ozet={
          <div className="pin-ozet">
            <div>
              <small>Bilgisayar</small>
              <b>{istek.ad}</b>
            </div>
            <div>
              <small>Onay kodu</small>
              <b className="kod">{`${istek.kod.slice(0, 3)} ${istek.kod.slice(3)}`}</b>
            </div>
          </div>
        }
        kapat={pinKapat}
        islem={async (p) => {
          const r = await api.cihazOnayla(istek.id, tasin, p);
          if (r.ok) kapat();
          return r;
        }}
      />
    );
  return (
    <Onay
      ikon="kalkan"
      baslik="Yeni giriş isteği"
      not={
        <>
          Bu girişi şu anda siz yapmıyorsanız <b>Reddet</b>’e basın: biri TC numaranızla hesabınıza girmeye çalışıyor olabilir. Köprü yönetimi dahil
          hiç kimse sizden telefonla ya da mesajla bu onayı istemez.
        </>
      }
      notUyari
      vazgecMetni="Reddet"
      vazgec={() => api.cihazReddet(istek.id)}
      onayMetni="Onayla"
      onayla={() => (setPin(true), false)}
      kapat={kapat}
    >
      <b>{istek.ad}</b> adlı bilgisayardan hesabınıza giriş yapılmak isteniyor. Bu adı o bilgisayar bildirir, doğruluğu denetlenemez: girişi ada değil
      koda bakarak onaylayın. O ekrandaki kod bununla aynı olmalı:
      <span className="onay-kodu kucuk" style={{ justifyContent: 'center', marginTop: 10 }}>
        {istek.kod.slice(0, 3)}
        <span>{istek.kod.slice(3)}</span>
      </span>
      <fieldset className="onay-secim">
        <legend>Yazışmalarınız yeni bilgisayara aktarılır. Bu bilgisayarı da kullanacak mısınız?</legend>
        <label className="secim">
          <input type="radio" name="tasinma" checked={!tasin} onChange={() => setTasin(false)} />
          <span>
            <b>İki bilgisayarı da kullanacağım</b>
            <small>İkisi de hesabınızda kalır. Köprü hangisinde PIN girerseniz orada kullanılır, öteki kilitlenir.</small>
          </span>
        </label>
        <label className="secim">
          <input type="radio" name="tasinma" checked={tasin} onChange={() => setTasin(true)} />
          <span>
            <b>Yeni bilgisayara taşınıyorum</b>
            <small>Yazışmalar ve hatırlatıcılar yeni bilgisayara geçince buradaki oturum kapanır.</small>
          </span>
        </label>
      </fieldset>
      {istek.kapanacak !== undefined && !tasin && (
        <p className="not" style={{ marginTop: 8 }}>
          Hesabınız en çok {CIHAZ_UST} bilgisayarda açık kalabilir. Onaylarsanız en uzun süredir açılmayan <b>{istek.kapanacak}</b> bilgisayarındaki
          oturum kapanır.
        </p>
      )}
    </Onay>
  );
}
